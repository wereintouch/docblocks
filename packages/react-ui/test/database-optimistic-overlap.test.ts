// @vitest-environment jsdom
import { act, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { rejectWrite, setup } from "./database-optimistic-overlap.helpers";

afterEach(cleanup);

describe("overlapping optimistic row edits", () => {
  it.each(["single", "batch", "paste"] as const)(
    "keeps a confirmed edit when an earlier %s fails before refetch",
    async (kind) => {
      const { result, rowId, cells, title, first, second, releaseRefresh } = await setup();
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
        await releaseRefresh();
      }
    }
  );

  it("rolls back only its own cells while a later batch edit is pending", async () => {
    const { result, rowId, cells, title, note, first, second, releaseRefresh } = await setup();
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
      await releaseRefresh();
    }
  });

  it.each(["single", "batch", "paste"] as const)(
    "undoes a committed %s without restoring a rejected value",
    async (kind) => {
      const { base, tableId, result, rowId, cells, title, first, second, releaseRefresh } = await setup();
      try {
        let earlier!: Promise<void>;
        await act(async () => {
          earlier = result.current.updateRow(rowId, { [title]: "Rejected" });
        });
        expect(cells()?.[title]).toBe("Rejected");
        await act(async () => {
          second.release();
          const data = result.current;
          const update = { rowId, cells: { [title]: "Committed" } };
          if (kind === "single") await data.updateRow(rowId, update.cells);
          else if (kind === "batch") await data.updateRows([update]);
          else await data.pasteRows({ updates: [update], creates: [{ [title]: "Pasted" }], beforeRowId: null });
        });
        await rejectWrite(earlier, first.reject);
        expect(cells()?.[title]).toBe("Committed");
      } finally {
        await releaseRefresh();
      }
      await act(async () => result.current.undo());
      const snapshot = await base.snapshotTable(tableId, {});
      expect(snapshot.page.rows.find((entry) => entry.id === rowId)?.cells[title]).toBe("Original");
    }
  );

  it("restores a preceding write that committed while the later edit was pending", async () => {
    const { base, tableId, result, rowId, title, first, second, releaseRefresh } = await setup({ cas: false });
    try {
      let earlier!: Promise<void>;
      let later!: Promise<void>;
      await act(async () => {
        earlier = result.current.updateRow(rowId, { [title]: "Predecessor" });
      });
      await act(async () => {
        later = result.current.updateRow(rowId, { [title]: "Successor" });
      });
      await act(async () => {
        first.release();
        await earlier;
        second.release();
        await later;
      });
    } finally {
      await releaseRefresh();
    }
    await act(async () => result.current.undo());
    const snapshot = await base.snapshotTable(tableId, {});
    expect(snapshot.page.rows.find((entry) => entry.id === rowId)?.cells[title]).toBe("Predecessor");
  });

  it.each(["single", "batch", "paste"] as const)(
    "undoes a same-tick %s to the previously committed value",
    async (kind) => {
      const { base, tableId, result, rowId, title, first, second, releaseRefresh } = await setup({ cas: false });
      try {
        await act(async () => {
          const data = result.current;
          const earlier = data.updateRow(rowId, { [title]: "Predecessor" });
          const update = { rowId, cells: { [title]: "Successor" } };
          const later =
            kind === "single"
              ? data.updateRow(rowId, update.cells)
              : kind === "batch"
                ? data.updateRows([update])
                : data.pasteRows({ updates: [update], creates: [{ [title]: "Pasted" }], beforeRowId: null });
          first.release();
          await earlier;
          second.release();
          await later;
        });
      } finally {
        await releaseRefresh();
      }
      await act(async () => result.current.undo());
      const snapshot = await base.snapshotTable(tableId, {});
      expect(snapshot.page.rows.find((entry) => entry.id === rowId)?.cells[title]).toBe("Predecessor");
    }
  );

  it.each([true, false])("restores the original cell if both writes fail (earlier first: %s)", async (earlierFirst) => {
    const { result, rowId, cells, title, first, second, releaseRefresh } = await setup();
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
      await releaseRefresh();
    }
  });
});
