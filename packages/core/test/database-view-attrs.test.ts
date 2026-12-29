import { describe, expect, it } from "vitest";

import { DATABASE_SUMMARY_OPS, InvalidAttrsError, validateBlockAttrs } from "../src";
import type { DatabaseSummary } from "../src";
import { createDoc, fromJSON } from "../src/core";
import type { Doc } from "../src/core";
import { BLOCK_REGISTRY, validateDoc } from "../src/schema";
import type { DatabaseBlock, DatabaseFilterPayload, DatabaseSortKey } from "../src/schema";

/**
 * The database block's view attributes (the external-form view state): the
 * `filter` (the recursive and/or payload — its own suite), the `sort` (the
 * ordered keys — its own suite), the `columnOrder` / `hiddenColumns` /
 * `widths` / `views` / `viewType`. These are CRDT block attrs (undo-able).
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

/** The strict validator on a single-block doc JSON (the block at `db`). */
const validate = (block: Record<string, unknown>): string[] => {
  const json = {
    v: 1,
    id: "r",
    title: "T",
    createdAt: CREATED_AT,
    blocks: {
      r: { type: "root", children: ["db"] },
      db: block,
    },
  };
  return validateDoc(json).map((error) => error.message);
};

const external = (attrs: Record<string, unknown>): Record<string, unknown> => ({
  type: "database",
  attrs: { tableId: "t1", ...attrs },
  rows: {},
  rowOrder: [],
});

describe("the view attrs (the external-form view state)", () => {
  it("the registry declares the view attrs (filter / sort / columnOrder / hiddenColumns / columnWidths / frozenColumns / rowHeight / views / viewType / name)", () => {
    const attrs = BLOCK_REGISTRY.database.attrs ?? {};
    expect(Object.keys(attrs).sort()).toEqual(
      [
        "viewSource",
        "boardGroupColumnId",
        "boardTitleColumnId",
        "boardFieldIds",
        "boardDetailFieldIds",
        "boardLaneOrder",
        "boardHiddenLanes",
        "columnOrder",
        "columnWidths",
        "columns",
        "filter",
        "frozenColumns",
        "headerHeight",
        "height",
        "hiddenColumns",
        "indent",
        "name",
        "rowHeight",
        "sort",
        "summaries",
        "tableId",
        "views",
        "viewType",
      ].sort()
    );
    expect(attrs.filter).toEqual({ kind: "object" });
    // The sort: the array's entry shape is checked by the validator's
    // database branch (the flat AttrSpec cannot express it).
    expect(attrs.sort).toEqual({ kind: "array" });
    expect(attrs.viewType).toEqual({ kind: "enum", values: ["table", "kanban", "calendar"] });
    expect(attrs.columnOrder).toEqual({ kind: "array", items: { kind: "string", nonEmpty: true } });
    expect(attrs.hiddenColumns).toEqual({ kind: "array", items: { kind: "string", nonEmpty: true } });
    expect(attrs.frozenColumns).toEqual({ kind: "array", items: { kind: "string", nonEmpty: true } });
    expect(attrs.rowHeight).toEqual({ kind: "enum", values: ["normal", "medium", "large"] });
    // The per-visible-column widths: px with the 50 floor (like the table's).
    expect(attrs.columnWidths).toEqual({ kind: "array", items: { kind: "number", min: 50 } });
    // The header row's height: px, the positivity only (the auto height is
    // the rendering floor, not a data bound).
    expect(attrs.headerHeight).toEqual({ kind: "number", positive: true });
    expect(attrs.views).toEqual({ kind: "array" });
    // The display name: the absent-or-empty string (the empty is the
    // "remove the override" idiom), so no nonEmpty constraint.
    expect(attrs.name).toEqual({ kind: "string" });
  });

  it("the view attrs round-trip (insertBlock + toJSON / fromJSON)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const filter: DatabaseFilterPayload = {
      logic: "and",
      conditions: [{ columnId: "count", op: "gt", value: 1 }],
      groups: [{ logic: "or", conditions: [{ columnId: "status", op: "eq", value: "done" }] }],
    };
    const sort: DatabaseSortKey[] = [
      { columnId: "status", direction: "asc" },
      { columnId: "count", direction: "desc" },
    ];
    const db = doc.insertBlock("database", {
      tableId: "t1",
      filter,
      sort,
      columnOrder: ["b", "a"],
      hiddenColumns: ["c"],
      views: [{ id: "v1", name: "Mine", sort }],
      viewType: "kanban",
    });

    const block = doc.getBlock(db)! as DatabaseBlock;
    expect(block.attrs.tableId).toBe("t1");
    expect(block.attrs.viewType).toBe("kanban");
    expect(block.attrs.hiddenColumns).toEqual(["c"]);

    const json = JSON.parse(JSON.stringify(doc.toJSON()));
    const other = fromJSON(json);
    const restored = other.getBlock(db)! as DatabaseBlock;
    expect(restored.attrs.viewType).toBe("kanban");
    expect(restored.attrs.columnOrder).toEqual(["b", "a"]);
    expect(restored.attrs.hiddenColumns).toEqual(["c"]);
    expect(restored.attrs.views).toEqual([{ id: "v1", name: "Mine", sort }]);
    expect(restored.attrs.filter).toEqual(filter);
    // The keys' order stands (the first key is the primary one).
    expect(restored.attrs.sort).toEqual(sort);
  });

  it("round-trips active and saved-view summaries independently", () => {
    const summaries: DatabaseSummary[] = [{ columnId: "total", op: "sum" }];
    const saved: DatabaseSummary[] = [{ columnId: "total", op: "median" }];
    const doc = createDoc();
    const id = doc.insertBlock("database", {
      tableId: "t1",
      summaries,
      views: [{ id: "v1", name: "Totals", summaries: saved }],
    });
    doc.updateBlock(id, { summaries: [] });
    expect((doc.getBlock(id) as DatabaseBlock).attrs.summaries).toEqual([]);
    doc.undo();
    const json = doc.toJSON();
    expect(validateDoc(json)).toEqual([]);
    expect(fromJSON(json).getBlock(id)).toMatchObject({ attrs: { summaries, views: [{ summaries: saved }] } });
    expect(DATABASE_SUMMARY_OPS).toEqual([
      "countEmpty",
      "countFilled",
      "percentEmpty",
      "percentFilled",
      "unique",
      "max",
      "min",
      "average",
      "sum",
      "median",
      "earliest",
      "latest",
    ]);
  });

  it.each([
    ["not an array", {}],
    ["empty column id", [{ columnId: "", op: "sum" }]],
    ["missing operator", [{ columnId: "amount" }]],
    ["unknown operator", [{ columnId: "amount", op: "range" }]],
    [
      "duplicate column id",
      [
        { columnId: "amount", op: "sum" },
        { columnId: "amount", op: "max" },
      ],
    ],
  ])("rejects invalid active and saved-view summaries: %s", (_, invalid) => {
    const summaries = invalid as DatabaseSummary[];
    const doc = createDoc();
    const id = doc.insertBlock("database", { tableId: "t1" });
    for (const patch of [{ summaries }, { views: [{ id: "v1", name: "Mine", summaries }] }]) {
      expect(validate(external(patch))).not.toEqual([]);
      expect(validateBlockAttrs("database", { tableId: "t1", ...patch })).not.toEqual([]);
      expect(() => doc.insertBlock("database", { tableId: "t1", ...patch })).toThrow(InvalidAttrsError);
      expect(() => doc.updateBlock(id, patch)).toThrow(InvalidAttrsError);
    }
    expect((doc.getBlock(id) as DatabaseBlock).attrs).toEqual({ tableId: "t1" });
  });

  it("preserves forward-compatible summaries while editing an unrelated attribute", () => {
    const doc = createDoc();
    const id = doc.insertBlock("database", { tableId: "t1" });
    const json = doc.toJSON();
    const future = [{ columnId: "unknown-column", op: "future-operator", format: "short" }];
    const summaries = future as unknown as DatabaseSummary[];
    const views = [{ id: "v1", name: "Future", summaries }];
    (json.blocks[id] as DatabaseBlock).attrs = { tableId: "t1", summaries, views };
    expect(validateDoc(json)).not.toEqual([]);
    expect(validateDoc(json, true)).toEqual([]);
    const restored = fromJSON(json);
    restored.updateBlock(id, { name: "Renamed" });
    expect(restored.toJSON().blocks[id]).toMatchObject({ attrs: { name: "Renamed", summaries: future, views } });
  });

  it("the name attr round-trips (the override and the empty-string removal idiom)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const db = doc.insertBlock("database", { tableId: "t1", name: "Tasks" });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.name).toBe("Tasks");
    // The empty string stands (it is the "remove the override" write;
    // updateBlock never removes attrs).
    doc.updateBlock(db, { name: "" });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.name).toBe("");

    const json = JSON.parse(JSON.stringify(doc.toJSON()));
    const restored = (fromJSON(json).getBlock(db)! as DatabaseBlock).attrs;
    expect(restored.name).toBe("");

    // A non-string name is rejected by the validator.
    const errors = validate(external({ name: 42 }));
    expect(errors.some((error) => error.includes("name"))).toBe(true);
  });

  it("an unknown viewType is rejected (the v1 enum)", () => {
    const errors = validate(external({ viewType: "gantt" }));
    expect(errors.some((error) => error.includes("viewType"))).toBe(true);
  });

  it("a non-array columnOrder / hiddenColumns is rejected", () => {
    expect(validate(external({ columnOrder: "a" }))).not.toEqual([]);
    expect(validate(external({ hiddenColumns: { a: 1 } }))).not.toEqual([]);
  });

  it("the columnWidths attr round-trips (the updateBlock patch; the 50 px floor stands)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const db = doc.insertBlock("database", { tableId: "t1" });

    doc.updateBlock(db, { columnWidths: [160, 90] });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.columnWidths).toEqual([160, 90]);

    // One undo step reverts the widths (the view state is the doc's data).
    doc.undo();
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.columnWidths).toBeUndefined();

    // The JSON round-trip keeps the widths.
    doc.updateBlock(db, { columnWidths: [160, 90] });
    const json = JSON.parse(JSON.stringify(doc.toJSON()));
    const restored = (fromJSON(json).getBlock(db)! as DatabaseBlock).attrs;
    expect(restored.columnWidths).toEqual([160, 90]);

    // Below the 50 px floor (or a non-number) the validator rejects the patch.
    expect(() => doc.updateBlock(db, { columnWidths: [40] })).toThrow();
    expect(() => doc.updateBlock(db, { columnWidths: ["wide"] as unknown as number[] })).toThrow();
  });

  it("the headerHeight attr round-trips (the drag's commit; the positive floor stands)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const db = doc.insertBlock("database", { tableId: "t1" });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.headerHeight).toBeUndefined();

    doc.updateBlock(db, { headerHeight: 96 });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.headerHeight).toBe(96);

    // One undo step reverts the height (the header height is the doc's data).
    doc.undo();
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.headerHeight).toBeUndefined();

    // The JSON round-trip keeps the height.
    doc.updateBlock(db, { headerHeight: 96 });
    const json = JSON.parse(JSON.stringify(doc.toJSON()));
    expect((fromJSON(json).getBlock(db)! as DatabaseBlock).attrs.headerHeight).toBe(96);

    // The data level checks the positivity only; the auto height is the
    // rendering floor (the UI's clamp), not a stored bound.
    expect(() => doc.updateBlock(db, { headerHeight: 0 })).toThrow();
    expect(() => doc.updateBlock(db, { headerHeight: -10 })).toThrow();
    expect(() => doc.updateBlock(db, { headerHeight: "tall" as unknown as number })).toThrow();
    expect(() => doc.updateBlock(db, { headerHeight: 28 })).not.toThrow();
  });
});
