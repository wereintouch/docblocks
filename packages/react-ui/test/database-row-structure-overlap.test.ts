// @vitest-environment jsdom
import { act, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { rejectWrite, setup } from "./database-optimistic-overlap.helpers";

afterEach(cleanup);

describe("overlapping structural row edits", () => {
  it.each(["move", "remove"] as const)("rolls back a rejected %s without reverting a later cell edit", async (kind) => {
    const { result, rowId, otherId, cells, title, first, second, releaseRefresh } = await setup();
    const rowIds = () => result.current.rows.map((row) => row.rowId);
    try {
      let earlier!: Promise<void>;
      await act(async () => {
        earlier = kind === "move" ? result.current.moveRow(rowId, null) : result.current.removeRow(otherId);
      });
      expect(rowIds()).toEqual(kind === "move" ? [otherId, rowId] : [rowId]);
      await act(async () => {
        second.release();
        await result.current.updateRow(rowId, { [title]: "Committed" });
      });
      await rejectWrite(earlier, first.reject);
      expect(rowIds()).toEqual([rowId, otherId]);
      expect(cells()?.[title]).toBe("Committed");
    } finally {
      await releaseRefresh();
    }
  });

  it("settles a rejected cell edit even while a pending removal hides its row", async () => {
    const { result, rowId, cells, title, first, second, releaseRefresh } = await setup();
    try {
      let update!: Promise<void>;
      let remove!: Promise<void>;
      await act(async () => {
        update = result.current.updateRow(rowId, { [title]: "Rejected" });
      });
      expect(cells()?.[title]).toBe("Rejected");
      await act(async () => {
        remove = result.current.removeRow(rowId);
      });
      expect(cells()).toBeUndefined();
      await rejectWrite(update, first.reject);
      expect(cells()).toBeUndefined();
      await rejectWrite(remove, second.reject);
      expect(cells()?.[title]).toBe("Original");
    } finally {
      await releaseRefresh();
    }
  });
});
