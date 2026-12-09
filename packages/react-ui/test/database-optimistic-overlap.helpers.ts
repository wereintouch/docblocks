import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

function gate() {
  let resolve!: () => void;
  let reject!: (error: BridgeError) => void;
  const promise = new Promise<void>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function setup({ cas = true } = {}) {
  const base = createMemoryDatabaseBridge();
  const { id: tableId } = (await base.createTable({ name: "Tasks" }, ctx())).result;
  const addColumn = async (name: string, position: number) =>
    (await base.createColumn(tableId, { column: { name, position, type: "text", nullable: true } }, ctx())).result.id;
  const title = await addColumn("Title", 0);
  const note = await addColumn("Note", 1);
  const { rows } = (
    await base.batchRows(
      tableId,
      {
        ops: [
          { op: "create", row: { [title]: "Original" } },
          { op: "create", row: { [title]: "Other" } },
        ],
      },
      ctx()
    )
  ).result;
  const rowId = rows[0]!.id;
  const otherId = rows[1]!.id;
  const first = gate();
  const second = gate();
  const refresh = gate();
  let holdRefresh = false;
  let requests = 0;
  const bridge: DatabaseBridge = {
    ...base,
    async describeProtocol() {
      const descriptor = await base.describeProtocol();
      return cas ? descriptor : { ...descriptor, capabilities: descriptor.capabilities.filter((cap) => cap !== "cas") };
    },
    async batchRows(...args) {
      await (requests++ === 0 ? first.promise : second.promise);
      return base.batchRows(...args);
    },
    async snapshotTable(...args) {
      if (holdRefresh) await refresh.promise;
      return base.snapshotTable(...args);
    },
  };
  const { result } = renderHook(() => useDatabaseTable(bridge, tableId), { reactStrictMode: true });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  holdRefresh = true;
  const cells = () => result.current.rows.find((entry) => entry.rowId === rowId)?.cells;
  return {
    base,
    tableId,
    result,
    rowId,
    otherId,
    cells,
    title,
    note,
    first: { release: first.resolve, reject: first.reject },
    second: { release: second.resolve, reject: second.reject },
    releaseRefresh: () => act(async () => refresh.resolve()),
  };
}

async function rejectWrite(write: Promise<unknown>, reject: (error: BridgeError) => void) {
  await act(async () => {
    const rejected = expect(write).rejects.toMatchObject({ code: "conflict" });
    reject(new BridgeError("conflict", "The row changed."));
    await rejected;
  });
}

export { rejectWrite, setup };
