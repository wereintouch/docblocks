import { describe, expect, it } from "vitest";

import {
  DATABASE_RATING_STYLES,
  DEFAULT_DATABASE_RATING,
  InvalidAttrsError,
  InvalidCellValueError,
  InvalidSnapshotError,
  MAX_DATABASE_RATING,
  createDoc,
  fromJSON,
  loadDoc,
  validateBlockAttrs,
  validateDoc,
} from "../src";
import type { DatabaseColumn, DatabaseRating, DocJSON } from "../src";

const RATING: DatabaseRating = { style: "heart", color: "#aBc123", max: 8 };
const SPECIAL_STRINGS = [
  ["user", "opaque:42"],
  ["url", "draft link"],
  ["email", "draft address"],
  ["phone", "draft number"],
] as const;

function inlineJson(columns: unknown[], cells: Record<string, unknown> = {}) {
  return {
    v: 1,
    id: "root",
    title: "Database",
    createdAt: "2026-01-01T00:00:00Z",
    blocks: {
      root: { type: "root", children: ["db"] },
      db: { type: "database", attrs: { columns }, rows: { row: cells }, rowOrder: ["row"] },
    },
  };
}

describe("inline database column fields", () => {
  it.each(SPECIAL_STRINGS)("stores %s as a nonempty string without interpreting it", (type, input) => {
    const column = { id: "col", name: "Special", type };
    const doc = createDoc();
    const id = doc.insertBlock("database", { columns: [column] });
    const row = doc.insertRow(id);
    doc.setCell(id, row, column.id, input);
    for (const invalid of ["", 1, false, [input], ...(type === "user" ? ["   "] : [])]) {
      expect(() => doc.setCell(id, row, column.id, invalid)).toThrow(InvalidCellValueError);
      expect(validateDoc(inlineJson([column], { col: invalid }))).toEqual([
        expect.objectContaining({ path: "blocks.db.rows.row.col" }),
      ]);
    }
    const json = doc.toJSON();
    expect(validateDoc(json)).toEqual([]);
    expect(fromJSON(json).getBlock(id)).toMatchObject({ rows: { [row]: { col: input } } });
  });

  it("exports the rating presets and bounds", () => {
    expect(DATABASE_RATING_STYLES).toEqual(["star", "heart", "thumbs-up", "flag", "smile"]);
    expect(DEFAULT_DATABASE_RATING).toEqual({ style: "star", color: "#eab308", max: 5 });
    expect(MAX_DATABASE_RATING).toBe(100);
  });

  it("uses the default or column-specific rating maximum and preserves unset cells", () => {
    const defaultColumn: DatabaseColumn = { id: "default", name: "Default", type: "rating" };
    const customColumn: DatabaseColumn = { id: "custom", name: "Custom", type: "rating", rating: RATING };
    const columns = [defaultColumn, customColumn];
    const doc = createDoc();
    const id = doc.insertBlock("database", { columns });
    const row = doc.insertRow(id);
    doc.setCell(id, row, "default", 1);
    doc.setCell(id, row, "default", 5);
    doc.setCell(id, row, "custom", 8);
    for (const value of [0, -1, 1.5, 6, "3", Infinity, NaN]) {
      expect(() => doc.setCell(id, row, "default", value)).toThrow(InvalidCellValueError);
    }
    expect(() => doc.setCell(id, row, "custom", 9)).toThrow(InvalidCellValueError);
    expect(() =>
      doc.updateBlock(id, { columns: [defaultColumn, { ...customColumn, rating: { ...RATING, max: 7 } }] })
    ).toThrow(InvalidAttrsError);
    expect(doc.getBlock(id)).toMatchObject({ attrs: { columns }, rows: { [row]: { default: 5, custom: 8 } } });
    expect(loadDoc(doc.encode()).getBlock(id)).toEqual(doc.getBlock(id));
    doc.setCell(id, row, "default", undefined);
    const restored = fromJSON(doc.toJSON()).getBlock(id);
    expect(restored).toMatchObject({ attrs: { columns }, rows: { [row]: { custom: 8 } } });
    expect(restored).not.toHaveProperty(["rows", row, "default"]);
  });

  it.each([
    ["rating", { ...RATING, style: "diamond" }],
    ["rating", { ...RATING, color: "#abc" }],
    ["rating", { ...RATING, color: "#abcdefaa" }],
    ["rating", { ...RATING, color: "#gggggg" }],
    ["rating", { ...RATING, max: 0 }],
    ["rating", { ...RATING, max: 101 }],
    ["rating", { ...RATING, max: 1.5 }],
    ["rating", { max: 5 }],
    ["rating", null],
    ["number", RATING],
  ])("rejects malformed or inapplicable rating settings (%s: %j)", (type, rating) => {
    const raw = { id: "col", name: "Rating", type, rating };
    const columns = [raw as unknown as DatabaseColumn];
    const doc = createDoc();
    const id = doc.insertBlock("database", { columns: [] });
    expect(validateBlockAttrs("database", { columns }).some(({ path }) => path.includes("rating"))).toBe(true);
    expect(validateDoc(inlineJson([raw])).some(({ path }) => path.includes("rating"))).toBe(true);
    expect(() => doc.insertBlock("database", { columns })).toThrow(InvalidAttrsError);
    expect(() => doc.updateBlock(id, { columns })).toThrow(InvalidAttrsError);
    expect(doc.getBlock(id)).toMatchObject({ attrs: { columns: [] } });
  });

  it.each([0, 1.5, 9, "4"])("rejects an invalid rating cell on strict validation and import (%j)", (value) => {
    const json = inlineJson([{ id: "col", name: "Rating", type: "rating", rating: RATING }], { col: value });
    expect(validateDoc(json)).toEqual([expect.objectContaining({ path: "blocks.db.rows.row.col" })]);
    expect(() => fromJSON(json as unknown as DocJSON)).toThrow(InvalidSnapshotError);
  });

  it("preserves additive column types and rating styles when reading a newer snapshot", () => {
    const columns = [
      { id: "col", name: "Rating", type: "rating", rating: { ...RATING, style: "diamond", outline: "thin" } },
      { id: "future", name: "Future", type: "future-column" },
    ];
    const json = inlineJson(columns, { col: 8, future: { payload: true } });
    expect(validateDoc(json)).not.toEqual([]);
    expect(validateDoc(json, true)).toEqual([]);
    const doc = fromJSON(json as unknown as DocJSON);
    doc.updateBlock("db", { name: "Renamed" });
    expect(doc.toJSON().blocks.db).toMatchObject({ attrs: { columns, name: "Renamed" }, rows: json.blocks.db.rows });
  });
});
