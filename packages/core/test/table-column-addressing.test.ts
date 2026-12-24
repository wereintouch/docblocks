import { expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidAttrsError, InvalidOperationError, InvalidRangeError, createDoc, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

function columnsOf(doc: Doc, table: string): string[] {
  const block = doc.getBlock(table);
  if (block?.type !== "table") throw new Error("Expected a table");
  return block.columnOrder;
}

function cellAttrs(doc: Doc, id: string) {
  const block = doc.getBlock(id);
  if (block?.type !== "table-cell") throw new Error("Expected a cell");
  return block.attrs;
}

function rawOrder(doc: Doc, id: string, key: string): string[] {
  const block = doc.raw.getMap("blocks").get(id) as Y.Map<unknown>;
  return (block.get(key) as Y.Array<string>).toArray();
}

function exchange(a: Doc, b: Doc): void {
  const aBefore = a.encode();
  const bBefore = b.encode();
  a.applyUpdate(bBefore);
  b.applyUpdate(aBefore);
}

function reorderedTable() {
  const a = createDoc({ id: "doc" });
  const table = a.insertTable({ rows: [["A", "B", "C"].map((text) => [{ text, marks: {} }])] });
  const cols = columnsOf(a, table);
  const row = a.getChildren(table)[0]!;
  const cells = a.getChildren(row);
  const paragraphs = cells.map((cell) => a.getChildren(cell)[0]!);
  const b = loadDoc(a.encode());
  a.moveTableColumn(table, 1, 0);
  b.moveTableColumn(table, 1, 0);
  exchange(a, b);
  for (const doc of [a, b]) {
    expect(rawOrder(doc, table, "columnOrder")).toEqual([cols[1], cols[1], cols[0], cols[2]]);
    expect(columnsOf(doc, table)).toEqual([cols[1], cols[0], cols[2]]);
  }
  return { a, b, table, row, cells, cols, paragraphs };
}

it("clears the visible column after concurrent moves and delivers the undo", () => {
  const { a, b, table, cells, paragraphs } = reorderedTable();
  const updates: Uint8Array[] = [];
  a.raw.on("update", (update: Uint8Array) => updates.push(update));
  const expectText = (values: string[]) => {
    for (const doc of [a, b]) expect(paragraphs.map((id) => doc.getText(id))).toEqual(values);
  };
  expectText(["A", "B", "C"]);
  a.clearTableColumn(table, 1);
  expect(updates).toHaveLength(1);
  b.applyUpdate(updates[0]!);
  expectText(["", "B", "C"]);
  for (const doc of [a, b]) expect(doc.getChildren(cells[0]!)).toEqual([]);

  a.undo();
  expect(updates).toHaveLength(2);
  b.applyUpdate(updates[1]!);
  for (const update of updates) b.applyUpdate(update);
  expectText(["A", "B", "C"]);
  expect(b.toJSON()).toEqual(a.toJSON());
});

it("sets column widths and colors by visible position", () => {
  const { a, table, cells, cols } = reorderedTable();
  a.setTableColumnWidth(table, 1, 180);
  expect(a.getBlock(table)).toMatchObject({ attrs: { columnWidths: [100, 180, 100] } });
  a.setTableColumnColor(table, 1, "#abcdef");
  expect(a.getBlock(cells[0]!)).toMatchObject({ attrs: { columnColor: "#abcdef" } });
  expect(cellAttrs(a, cells[1]!)).toEqual({ columnId: cols[1] });
  expect(() => a.setTableColumnWidth(table, 3, 180)).toThrow(InvalidRangeError);
});

it("uses visible columns for width patches, cell binding checks, and new rows", () => {
  const { a, table, cells, cols } = reorderedTable();
  a.updateBlock(table, { columnWidths: [120, 160, 180] });
  expect(a.getBlock(table)).toMatchObject({ attrs: { columnWidths: [120, 160, 180] } });
  expect(() => a.updateBlock(cells[0]!, { columnId: cols[1] })).toThrow(InvalidAttrsError);
  a.setTableColumnColor(table, 1, "#abcdef");
  const newRow = a.insertTableRow(table);
  const newCells = a.getChildren(newRow);
  expect(newCells.map((id) => cellAttrs(a, id))).toEqual([
    { columnId: cols[1] },
    { columnId: cols[0], columnColor: "#abcdef" },
    { columnId: cols[2] },
  ]);
  expect(validateDoc(a.toJSON())).toEqual([]);
});

it("inserts before the requested visible column and rejects adding to a full row", () => {
  const { a, table, row, cells, cols } = reorderedTable();
  a.insertTableColumn(table, 2);
  const [b, first, inserted, c] = columnsOf(a, table);
  expect([b, first, c]).toEqual([cols[1], cols[0], cols[2]]);
  expect([b, first, c]).not.toContain(inserted);
  const rowCells = a.getChildren(row);
  expect(rowCells.map((id) => cellAttrs(a, id))).toEqual([b, first, inserted, c].map((columnId) => ({ columnId })));
  expect(() => a.insertBlock("table-cell", undefined, { parent: row })).toThrow(InvalidOperationError);
  expect(() => a.removeBlock(cells[0]!)).toThrow(InvalidOperationError);
  expect(a.getChildren(row).filter((id) => cells.includes(id))).toEqual([cells[1], cells[0], cells[2]]);
  expect(validateDoc(a.toJSON())).toEqual([]);
});

it("duplicates the requested visible column with its own cell content", () => {
  const { a, table, row, cells, cols } = reorderedTable();
  a.duplicateTableColumn(table, 1);
  const [b, first, copied, c] = columnsOf(a, table);
  expect([b, first, c]).toEqual([cols[1], cols[0], cols[2]]);
  expect([b, first, c]).not.toContain(copied);
  const [bCell, aCell, copy, cCell] = a.getChildren(row);
  expect([bCell, aCell, cCell]).toEqual([cells[1], cells[0], cells[2]]);
  expect(a.getText(a.getChildren(copy!)[0]!)).toBe("A");
  expect(validateDoc(a.toJSON())).toEqual([]);
});

it("removes every occurrence of the chosen column and restores it on undo", () => {
  const { a, b, table, row, cells, cols, paragraphs } = reorderedTable();
  a.removeTableColumn(table, 0);
  exchange(a, b);
  for (const doc of [a, b]) {
    expect(columnsOf(doc, table)).toEqual([cols[0], cols[2]]);
    expect(rawOrder(doc, row, "children")).toEqual([cells[0], cells[2]]);
    expect(paragraphs.map((id) => doc.getText(id))).toEqual(["A", "", "C"]);
  }
  a.undo();
  exchange(a, b);
  expect(columnsOf(b, table)).toEqual([cols[1], cols[0], cols[2]]);
  expect(paragraphs.map((id) => b.getText(id))).toEqual(["A", "B", "C"]);
});

it("moves a duplicated column to the visible end without leaving a shadow occurrence", () => {
  const { a, table, row, cols, cells } = reorderedTable();
  a.moveTableColumn(table, 0, 3);
  expect(columnsOf(a, table)).toEqual([cols[0], cols[2], cols[1]]);
  expect(a.getChildren(row)).toEqual([cells[0], cells[2], cells[1]]);
  expect(validateDoc(a.toJSON())).toEqual([]);
});

it("keeps unrelated array entries addressable by a parallel move", () => {
  const { a, b, table, row, cells, cols, paragraphs } = reorderedTable();
  a.moveTableColumn(table, 1, 0);
  expect(columnsOf(a, table)).toEqual([cols[0], cols[1], cols[2]]);
  expect(rawOrder(a, table, "columnOrder")).toEqual([cols[0], cols[1], cols[1], cols[2]]);
  b.moveTableColumn(table, 2, 0);
  b.insertText(paragraphs[2]!, 1, "!");
  exchange(a, b);
  for (const doc of [a, b]) {
    expect(rawOrder(doc, table, "columnOrder").filter((id) => id === cols[2])).toHaveLength(1);
    expect(rawOrder(doc, row, "children").filter((id) => id === cells[2])).toHaveLength(1);
    expect(doc.getText(paragraphs[2]!)).toBe("C!");
    expect(validateDoc(doc.toJSON())).toEqual([]);
  }
  expect(a.toJSON()).toEqual(b.toJSON());
});

it("restores a split cell at its visible column after concurrent moves", () => {
  const { a, table, row, cols } = reorderedTable();
  a.mergeTableCells(table, { row: 0, col: 1 }, { row: 0, col: 2 });
  a.splitTableCells(table, 0, 1);
  expect(a.getChildren(row).map((id) => cellAttrs(a, id))).toEqual(
    [cols[1], cols[0], cols[2]].map((columnId) => ({ columnId }))
  );
  expect(validateDoc(a.toJSON())).toEqual([]);
});
