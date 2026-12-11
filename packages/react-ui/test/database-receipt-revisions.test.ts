// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { BatchOp, DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

afterEach(cleanup);

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function setup({ stream = true } = {}) {
  const base = createMemoryDatabaseBridge();
  const { id: tableId } = (await base.createTable({ name: "Tasks" }, ctx())).result;
  const { id: columnId } = (
    await base.createColumn(tableId, { column: { name: "Title", type: "text", position: 0, nullable: true } }, ctx())
  ).result;
  const { rows } = (
    await base.batchRows(
      tableId,
      {
        ops: [
          { op: "create", row: {} },
          { op: "create", row: {} },
        ],
      },
      ctx()
    )
  ).result;
  const [first, second] = rows;
  const releaseReceipt = gate();
  const releaseSnapshot = gate();
  let holdSnapshot = false;
  let firstReceipt: Awaited<ReturnType<DatabaseBridge["batchRows"]>> | undefined;
  const writes: BatchOp[][] = [];
  const bridge: DatabaseBridge = {
    ...base,
    async batchRows(...args) {
      writes.push(args[1].ops);
      const firstWrite = writes.length === 1;
      const receipt = await base.batchRows(...args);
      if (firstWrite) {
        firstReceipt = receipt;
        await releaseReceipt.promise;
      }
      return receipt;
    },
    async snapshotTable(...args) {
      if (holdSnapshot) await releaseSnapshot.promise;
      return base.snapshotTable(...args);
    },
    subscribeTable(id, input, observer) {
      return base.subscribeTable(id, input, stream ? observer : { ...observer, event: () => undefined });
    },
  };
  const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  return {
    base,
    tableId,
    columnId,
    rowId: first!.id,
    otherId: second!.id,
    result,
    writes,
    firstReceipt: () => firstReceipt,
    holdSnapshots: () => {
      holdSnapshot = true;
    },
    releaseReceipt: releaseReceipt.release,
    releaseSnapshots: () => act(async () => releaseSnapshot.release()),
  };
}

describe("row revision ordering", () => {
  it.each(["update", "insert"] as const)(
    "uses the newer snapshot revision after a late %s receipt, before its refetch finishes",
    async (kind) => {
      const h = await setup();
      try {
        let pending!: Promise<unknown>;
        await act(async () => {
          const cells = { [h.columnId]: "First edit" };
          pending = kind === "update" ? h.result.current.updateRow(h.rowId, cells) : h.result.current.insertRow(cells);
        });
        await waitFor(() => expect(h.firstReceipt()).toBeDefined());
        const rowId = kind === "update" ? h.rowId : h.firstReceipt()!.result.rows[0]!.id;
        const peer = await act(async () =>
          h.base.batchRows(h.tableId, { ops: [{ op: "update", rowId, cells: { [h.columnId]: "Peer edit" } }] }, ctx())
        );
        await waitFor(() => expect(h.result.current.revisionOf(rowId)).toBe(peer.revisions[rowId]));

        h.holdSnapshots();
        await act(async () => {
          h.releaseReceipt();
          await pending;
        });
        expect(h.result.current.revisionOf(rowId)).toBe(peer.revisions[rowId]);
        await act(async () => h.result.current.updateRow(rowId, { [h.columnId]: "Next edit" }));
        expect(h.writes.at(-1)).toMatchObject([{ op: "update", rowId, expectedRevision: peer.revisions[rowId] }]);
      } finally {
        h.releaseReceipt();
        await h.releaseSnapshots();
      }
    }
  );

  it.each(["single", "batch", "paste"] as const)(
    "keeps the newer receipt's revision when a late %s receipt arrives",
    async (kind) => {
      const h = await setup({ stream: false });
      h.holdSnapshots();
      try {
        let pending!: Promise<unknown>;
        await act(async () => {
          const cells = { [h.columnId]: "First edit" };
          const updates = [
            { rowId: h.rowId, cells },
            { rowId: h.otherId, cells },
          ];
          const data = h.result.current;
          pending =
            kind === "single"
              ? data.updateRow(h.rowId, cells)
              : kind === "batch"
                ? data.updateRows(updates)
                : data.pasteRows({ updates, creates: [{ [h.columnId]: "Pasted" }], beforeRowId: null });
        });
        await waitFor(() => expect(h.firstReceipt()).toBeDefined());
        const earlier = h.firstReceipt()!;
        await act(async () =>
          h.result.current.updateRow(h.rowId, { [h.columnId]: "Second edit" }, earlier.revisions[h.rowId])
        );
        const latestRevision = h.result.current.revisionOf(h.rowId);
        expect(latestRevision).toBeDefined();
        expect(latestRevision).not.toBe(earlier.revisions[h.rowId]);

        await act(async () => {
          h.releaseReceipt();
          await pending;
        });
        expect(h.result.current.revisionOf(h.rowId)).toBe(latestRevision);
        if (kind !== "single") expect(h.result.current.revisionOf(h.otherId)).toBe(earlier.revisions[h.otherId]);
        await act(async () => h.result.current.updateRow(h.rowId, { [h.columnId]: "Third edit" }));
        expect(h.writes.at(-1)).toMatchObject([{ op: "update", rowId: h.rowId, expectedRevision: latestRevision }]);
      } finally {
        h.releaseReceipt();
        await h.releaseSnapshots();
      }
    }
  );
});
