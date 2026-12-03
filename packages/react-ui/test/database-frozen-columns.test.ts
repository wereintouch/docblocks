// @vitest-environment node
// The frozen columns' pure helpers: the visual order (the frozen group over
// the unfrozen group), the pin / unpin (the end-append + the width rebase),
// the frozen move, and the delete's prune.
import { describe, expect, it } from "vitest";

import type { BridgeColumn } from "../src/database/bridge";
import {
  frozenColumnIds,
  moveFrozenColumn,
  moveVisibleColumn,
  pinColumn,
  unpinColumn,
  visibleColumns,
} from "../src/database/grid/column-order";
import { pruneColumnFromView } from "../src/database/grid/view-state";

const col = (id: string, system?: string): BridgeColumn =>
  ({ id, name: id, type: "text", ...(system !== undefined ? { system: system as "id" } : {}) }) as BridgeColumn;

const columns = [col("a"), col("b"), col("c"), col("sys-id", "id"), col("sys-created", "created")];

describe("the frozen columns' visual order", () => {
  it("stands the frozen group first (the pin order) then the unfrozen group", () => {
    const order = visibleColumns(columns, ["c", "a", "b"], undefined, ["b", "sys-created"]);
    expect(order.map((column) => column.id)).toEqual(["b", "sys-created", "c", "a", "sys-id"]);
  });

  it("a frozen system column leaves the unfrozen tail; the rest stay tail-pinned", () => {
    const order = visibleColumns(columns, undefined, undefined, ["sys-id"]);
    expect(order.map((column) => column.id)).toEqual(["sys-id", "a", "b", "c", "sys-created"]);
  });

  it("hidden wins over frozen (the column stands out of the visual order)", () => {
    expect(visibleColumns(columns, undefined, ["b"], ["b"]).map((column) => column.id)).not.toContain("b");
  });

  it("a dangling frozen id drops", () => {
    expect(visibleColumns(columns, undefined, undefined, ["ghost", "a"]).map((column) => column.id)).toEqual([
      "a",
      "b",
      "c",
      "sys-id",
      "sys-created",
    ]);
  });
});

describe("the pin / unpin (the end append + the width rebase)", () => {
  it("a newly frozen column lands at the end of the frozen list", () => {
    const result = pinColumn(columns, ["a", "b", "c"], undefined, ["b"], undefined, "c");
    expect(result.frozenColumns).toEqual(["b", "c"]);
  });

  it("an unpinned column returns to its column-order slot (a system one to the tail)", () => {
    expect(
      unpinColumn(columns, ["a", "b", "c"], undefined, ["sys-id", "b"], undefined, "sys-id").frozenColumns
    ).toEqual(["b"]);
    // The unfrozen system column stands at the tail of the unfrozen group.
    const order = visibleColumns(columns, ["a", "b", "c"], undefined, ["b"]);
    expect(order.map((column) => column.id)).toEqual(["b", "a", "c", "sys-id", "sys-created"]);
  });

  it("the pin / unpin rebase the positional widths over the visible move", () => {
    const widths = [10, 20, 30, 40, 50];
    const pinned = pinColumn(columns, undefined, undefined, undefined, widths, "c");
    // c moves from visible index 2 to the frozen group's end (index 0).
    expect(pinned.columnWidths).toEqual([30, 10, 20, 40, 50]);
    const unpinned = unpinColumn(columns, undefined, undefined, ["c"], pinned.columnWidths, "c");
    // c returns from index 0 to its column-order slot (index 2).
    expect(unpinned.columnWidths).toEqual([10, 20, 30, 40, 50]);
  });
});

describe("the frozen move", () => {
  it("moves a frozen column within the frozen group", () => {
    expect(moveFrozenColumn(columns, ["a", "b", "c"], undefined, "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveFrozenColumn(columns, ["a", "b", "c"], undefined, "c", 0)).toEqual(["c", "a", "b"]);
  });

  it("the unfrozen move keeps the frozen ids and the hidden ids in place", () => {
    const cols = [col("a"), col("b"), col("c"), col("d")];
    const order = moveVisibleColumn(cols, ["a", "b", "c", "d"], ["c"], ["b"], "a", 1);
    // a moves within the unfrozen visible [a, d] to index 1 (after d).
    expect(visibleColumns(cols, order, ["c"], ["b"]).map((column) => column.id)).toEqual(["b", "d", "a"]);
  });
});

describe("the delete's prune drops the frozen id", () => {
  it("a deleted column's id leaves the frozen list", () => {
    const patch = pruneColumnFromView(
      { columnOrder: ["a", "b"], hiddenColumns: [], columnWidths: [10, 20], frozenColumns: ["b", "a"] },
      "b",
      [col("a"), col("b")]
    );
    expect(patch.frozenColumns).toEqual(["a"]);
  });
});

describe("the frozen ids' read", () => {
  it("the frozen ids stand in the pin order (unknown ids drop)", () => {
    expect(frozenColumnIds(columns, ["b", "ghost", "a"])).toEqual(["b", "a"]);
  });
});
