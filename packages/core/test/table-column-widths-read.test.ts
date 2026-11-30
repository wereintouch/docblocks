import { describe, expect, it } from "vitest";

import { createDoc, fromJSON } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DocJSON, TableBlock } from "../src/schema";

const CREATED_AT = "2026-01-01T00:00:00Z";

const newDoc = (): Doc => createDoc({ id: "tbl", createdAt: CREATED_AT });

/** A `cols`-wide table (no explicit widths) with one complete row. */
const buildTable = (doc: Doc, cols: number): string => {
  const table = doc.insertBlock("table", { cols });
  const row = doc.insertBlock("table-row", undefined, { parent: table });
  for (let c = 0; c < cols; c += 1) doc.insertBlock("table-cell", undefined, { parent: row });
  return table;
};

/** The table block's read snapshot. */
const tableOf = (doc: Doc, tableId: string): TableBlock => {
  const block = doc.getBlock(tableId);
  if (block === null || block.type !== "table") throw new Error("the block is not a table");
  return block;
};

/** The table's columnWidths in the exported JSON. */
const jsonWidths = (json: DocJSON, tableId: string): number[] | undefined => {
  const block = json.blocks[tableId];
  if (block === undefined || block.type !== "table") return undefined;
  // The union stands the opaque entry over the unknown-type blocks (the
  // type discriminant is not exhaustive there) — the cast narrows the
  // table's attrs shape.
  return (block.attrs as { columnWidths?: number[] } | undefined)?.columnWidths;
};

describe("the table's columnWidths read derivation", () => {
  it("a table with no stored widths stands no columnWidths attr (the snapshot and the JSON)", () => {
    const doc = newDoc();
    const table = buildTable(doc, 3);
    expect(tableOf(doc, table).attrs?.columnWidths).toBeUndefined();
    const json = doc.toJSON();
    expect(jsonWidths(json, table)).toBeUndefined();
    expect(validateDoc(json)).toEqual([]);
  });

  it("insertTableColumn writes no width entry (the attr stays absent)", () => {
    const doc = newDoc();
    const table = buildTable(doc, 2);
    doc.insertTableColumn(table, 1);
    expect(tableOf(doc, table).attrs?.columnWidths).toBeUndefined();
    expect(jsonWidths(doc.toJSON(), table)).toBeUndefined();
  });

  it("one stored width stands the full derived array (the absent keys the default)", () => {
    const doc = newDoc();
    const table = buildTable(doc, 3);
    doc.setTableColumnWidth(table, 0, 150);
    expect(tableOf(doc, table).attrs?.columnWidths).toEqual([150, 100, 100]);
    expect(jsonWidths(doc.toJSON(), table)).toEqual([150, 100, 100]);
  });

  it("the caller's initial widths stand stored (the explicit array, not the default)", () => {
    const doc = newDoc();
    const table = doc.insertBlock("table", { cols: 2, columnWidths: [120, 90] });
    doc.insertBlock("table-row", undefined, { parent: table });
    expect(tableOf(doc, table).attrs?.columnWidths).toEqual([120, 90]);
    expect(jsonWidths(doc.toJSON(), table)).toEqual([120, 90]);
  });

  it("a widthless table's export round-trips without the attr (byte-stable)", () => {
    const doc = newDoc();
    const table = buildTable(doc, 2);
    const once = doc.toJSON();
    const reloaded = fromJSON(once);
    const twice = reloaded.toJSON();
    expect(jsonWidths(twice, table)).toBeUndefined();
    expect(twice).toEqual(once);
    expect(validateDoc(twice)).toEqual([]);
  });
});
