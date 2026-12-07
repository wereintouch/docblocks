// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

function gate() {
  let release!: () => void;
  let reject!: (error: BridgeError) => void;
  const promise = new Promise<void>((resolve, fail) => {
    release = resolve;
    reject = fail;
  });
  return { promise, release, reject };
}

async function setup() {
  const base = createMemoryDatabaseBridge();
  const { id: tableId } = (await base.createTable({ name: "Tasks" }, ctx())).result;
  const addColumn = async (name: string, position: number) =>
    (await base.createColumn(tableId, { column: { name, position, type: "text", nullable: true } }, ctx())).result.id;
  const title = await addColumn("Title", 0);
  const note = await addColumn("Note", 1);
  const row = (await base.batchRows(tableId, { ops: [{ op: "create", row: { [title]: "Original" } }] }, ctx())).result
    .rows[0]!;
  const first = gate();
  const second = gate();
  const refresh = gate();
  let holdRefresh = false;
  let requests = 0;
  const bridge: DatabaseBridge = {
    ...base,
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
  const cells = () => result.current.rows[0]?.cells;
  return { result, rowId: row.id, cells, title, note, first, second, refresh };
}

async function rejectWrite(write: Promise<unknown>, reject: (error: BridgeError) => void) {
  await act(async () => {
    const rejected = expect(write).rejects.toMatchObject({ code: "conflict" });
    reject(new BridgeError("conflict", "The row changed."));
    await rejected;
  });
}

async function releaseRefresh(refresh: ReturnType<typeof gate>) {
  await act(async () => {
    refresh.release();
  });
}

afterEach(cleanup);

describe("overlapping optimistic row edits", () => {
  it.each(["single", "batch", "paste"] as const)(
    "keeps a confirmed edit when an earlier %s fails before refetch",
    async (kind) => {
      const { result, rowId, cells, title, first, second, refresh } = await setup();
      try {
        let earlier!: Promise<unknown>;
        let later!: Promise<void>;
        await act(async () => {
          const update = { rowId, cells: { [title]: "Earlier" } };
          const data = result.current;
          earlier =
            kind === "single"
              ? data.updateRow(rowId, update.cells)
              : kind === "batch"
                ? data.updateRows([update])
                : data.pasteRows({ updates: [update], creates: [{ [title]: "New row" }], beforeRowId: null });
          later = data.updateRow(rowId, { [title]: "Later" });
        });
        await act(async () => {
          second.release();
          await later;
        });
        await rejectWrite(earlier, first.reject);
        expect(cells()?.[title]).toBe("Later");
      } finally {
        await releaseRefresh(refresh);
      }
    }
  );

  it("rolls back only its own cells while a later batch edit is pending", async () => {
    const { result, rowId, cells, title, note, first, second, refresh } = await setup();
    try {
      let earlier!: Promise<void>;
      let later!: Promise<void>;
      await act(async () => {
        earlier = result.current.updateRow(rowId, { [title]: "Earlier" });
        later = result.current.updateRows([{ rowId, cells: { [note]: "Later" } }]);
      });
      await rejectWrite(earlier, first.reject);
      expect(cells()).toMatchObject({ [title]: "Original", [note]: "Later" });
      await rejectWrite(later, second.reject);
      expect(cells()?.[title]).toBe("Original");
      expect(cells()).not.toHaveProperty(note);
    } finally {
      await releaseRefresh(refresh);
    }
  });

  it.each([true, false])("restores the original cell if both writes fail (earlier first: %s)", async (earlierFirst) => {
    const { result, rowId, cells, title, first, second, refresh } = await setup();
    try {
      let earlier!: Promise<void>;
      let later!: Promise<void>;
      await act(async () => {
        earlier = result.current.updateRow(rowId, { [title]: "Earlier" });
      });
      await act(async () => {
        later = result.current.updateRow(rowId, { [title]: "Later" });
      });
      if (earlierFirst) {
        await rejectWrite(earlier, first.reject);
        expect(cells()?.[title]).toBe("Later");
        await rejectWrite(later, second.reject);
      } else {
        await rejectWrite(later, second.reject);
        expect(cells()?.[title]).toBe("Earlier");
        await rejectWrite(earlier, first.reject);
      }
      expect(cells()?.[title]).toBe("Original");
    } finally {
      await releaseRefresh(refresh);
    }
  });
});
