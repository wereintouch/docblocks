// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

const context = (): MutationContext => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });

it("retains the subscription when a write completes during cursor recovery", async () => {
  const real = createMemoryDatabaseBridge();
  const table = await real.createTable({ name: "People" }, context());
  const column = await real.createColumn(
    table.result.id,
    {
      column: { name: "Name", type: "text", position: 0, nullable: true },
    },
    context()
  );
  for (const name of ["Alice", "Bob"]) {
    await real.batchRows(
      table.result.id,
      { ops: [{ op: "create", row: { [column.result.id]: name }, beforeRowId: null }] },
      context()
    );
  }
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  let releaseBaseline!: () => void;
  const baselineGate = new Promise<void>((resolve) => {
    releaseBaseline = resolve;
  });
  let baselineStarted = false;
  let gateBaseline = false;
  let active = 0;
  let failWrite = false;
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async (id, query) => {
      const snapshot = await real.snapshotTable(id, { ...query, limit: 1 });
      if (gateBaseline) {
        gateBaseline = false;
        baselineStarted = true;
        await baselineGate;
      }
      return snapshot;
    },
    queryNextPage: async () => {
      throw new BridgeError("cursor_expired", "Expired");
    },
    batchRows: async (...args) => {
      if (failWrite) throw new BridgeError("unavailable", "Write failed");
      const receipt = await real.batchRows(...args);
      await writeGate;
      return receipt;
    },
    subscribeTable: (id, input, observer) => {
      const handle = real.subscribeTable(id, input, observer);
      active++;
      return {
        unsubscribe: () => {
          active--;
          handle.unsubscribe();
        },
      };
    },
  };
  const { result } = renderHook(() => useDatabaseTable(bridge, table.result.id));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  let pending!: Promise<string | null>;
  act(() => {
    pending = result.current.insertRow();
  });
  await waitFor(() => expect(result.current.nextCursor).not.toBeNull());
  gateBaseline = true;
  await act(async () => {
    await result.current.loadMore();
  });
  await waitFor(() => expect(baselineStarted).toBe(true));
  await act(async () => {
    releaseWrite();
    await pending;
  });
  failWrite = true;
  await act(async () => {
    await expect(result.current.insertRow()).rejects.toThrow("Write failed");
  });
  await act(async () => {
    releaseBaseline();
  });
  await waitFor(() => expect(active).toBe(1));
  expect(result.current.canUndo).toBe(true);
  expect(result.current.error).toBe("Write failed");
  await act(async () => {
    await real.batchRows(
      table.result.id,
      { ops: [{ op: "update", rowId: result.current.rows[0]!.rowId, cells: { [column.result.id]: "Peer" } }] },
      context()
    );
  });
  await waitFor(() => expect(result.current.rows[0]?.cells[column.result.id]).toBe("Peer"));
});
