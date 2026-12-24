import { expect, it, vi } from "vitest";

import type { BridgeColumn } from "../src/database/bridge";
import { cellKeyOf } from "../src/database/grid/cell-text";
import { clearGridCells, selectedGridRowIds } from "../src/database/grid/grid-cell-actions";
import type { UseDatabaseTable } from "../src/database/use-database-table";

it("distinguishes cell pairs containing null characters", () => {
  const pairs = [
    ["a\u0000b", "c"],
    ["a", "b\u0000c"],
    ["", ""],
    ["a", "c"],
  ];
  expect(new Set(pairs.map(([row, column]) => cellKeyOf(row!, column!))).size).toBe(pairs.length);
  expect(cellKeyOf("a\u0000b", "c")).not.toContain("\u0000");
});

it("clears the exact selected cells and returns the exact selected rows", async () => {
  const updateRows = vi.fn().mockResolvedValue(undefined);
  const data = { updateRows } as unknown as UseDatabaseTable;
  const columns: BridgeColumn[] = [
    { id: "c", name: "c", type: "text" },
    { id: "b\u0000c", name: "other", type: "text" },
  ];
  const selected = new Set([cellKeyOf("a\u0000b", "c"), cellKeyOf("a", "b\u0000c")]);
  await clearGridCells(selected, data, columns);
  expect(updateRows).toHaveBeenCalledWith([
    { rowId: "a\u0000b", cells: { c: null } },
    { rowId: "a", cells: { "b\u0000c": null } },
  ]);
  expect(selectedGridRowIds(selected)).toEqual(["a\u0000b", "a"]);
});
