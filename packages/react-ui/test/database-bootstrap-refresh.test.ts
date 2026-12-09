// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

const context = (): MutationContext => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("bootstrap refresh lifecycle", () => {
  it("does not apply an old filter's mutation callback to a new bootstrap", async () => {
    const real = createMemoryDatabaseBridge();
    const table = await real.createTable({ name: "Rows" }, context());
    const column = await real.createColumn(
      table.result.id,
      {
        column: { name: "Name", type: "text", position: 0, nullable: true },
      },
      context()
    );
    const write = gate();
    const snapshot = gate();
    let snapshots = 0;
    let written = false;
    const bridge: DatabaseBridge = {
      ...real,
      subscribeTable: () => ({ unsubscribe: () => undefined }),
      batchRows: async (...args) => {
        const receipt = await real.batchRows(...args);
        written = true;
        await write.promise;
        return receipt;
      },
      snapshotTable: async (...args) => {
        snapshots++;
        if (snapshots === 2) await snapshot.promise;
        return real.snapshotTable(...args);
      },
    };
    const filter = {
      logic: "and" as const,
      conditions: [{ columnId: column.result.id, op: "contains", value: "missing" }],
    };
    const { result, rerender } = renderHook(
      ({ filtered }) => useDatabaseTable(bridge, table.result.id, filtered ? filter : undefined),
      {
        initialProps: { filtered: false },
      }
    );
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    let pending!: Promise<string | null>;
    act(() => {
      pending = result.current.insertRow();
    });
    await waitFor(() => expect(written).toBe(true));
    rerender({ filtered: true });
    await waitFor(() => expect(snapshots).toBe(2));
    await act(async () => {
      write.release();
      await pending;
    });
    await act(async () => {
      snapshot.release();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toEqual([]);
    expect(result.current.pendingRow).toBeNull();
  });
});
