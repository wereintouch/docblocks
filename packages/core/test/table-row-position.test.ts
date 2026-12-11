import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidOperationError, InvalidRangeError, createDoc, loadDoc, resolveTableGrid } from "../src/core";
import type { Doc } from "../src/core";

function rawChildren(doc: Doc, id: string): Y.Array<string> {
  const block = doc.raw.getMap("blocks").get(id);
  const order = block instanceof Y.Map ? block.get("children") : undefined;
  if (!(order instanceof Y.Array)) throw new Error(`Missing child order for ${id}`);
  return order as Y.Array<string>;
}

function race(withMerge = false) {
  const seed = createDoc({ id: "row-move-race" });
  const table = seed.insertTable({
    rows: ["A", "B", "C", "D", "E", "F"].map((text) => [
      [{ text: text.toLowerCase(), marks: {} }],
      [{ text, marks: {} }],
      [],
    ]),
  });
  const [first, moved, third, anchorRow, coveredRow, last] = seed.getChildren(table);
  const base = seed.encode();
  const a = loadDoc(base);
  const b = loadDoc(base);
  a.moveTableRow(table, moved!, 0);
  b.moveTableRow(table, moved!, 3);
  if (withMerge) a.mergeTableCells(table, { row: 3, col: 0 }, { row: 4, col: 0 });
  const left = a.encode();
  const right = b.encode();
  a.applyUpdate(right);
  b.applyUpdate(left);
  expect(a.toJSON()).toEqual(b.toJSON());
  const doc = loadDoc(a.encode());
  expect(rawChildren(doc, table).toArray()).toEqual([moved, first, third, moved, anchorRow, coveredRow, last]);
  expect(rowTexts(doc, table)).toEqual(
    withMerge ? ["bB", "aA", "cC", "dD", "E", "fF"] : ["bB", "aA", "cC", "dD", "eE", "fF"]
  );
  return { doc, table, moved: moved!, anchorRow: anchorRow!, coveredRow: coveredRow!, last: last! };
}

function rowTexts(doc: Doc, table: string): string[] {
  return doc.getChildren(table).map((row) =>
    doc
      .getChildren(row)
      .flatMap((cell) => doc.getChildren(cell))
      .map((paragraph) => doc.getText(paragraph))
      .join("")
  );
}

describe("row positions after concurrent moves of the same row", () => {
  it("inserts at a visible position and rejects one past the visible end", () => {
    const { doc, table, last } = race();
    const before = doc.toJSON();
    expect(() => doc.insertTableRow(table, 7)).toThrow(InvalidRangeError);
    expect(doc.toJSON()).toEqual(before);
    const row = doc.insertTableRow(table, 5);
    expect(doc.getChildren(table).slice(-2)).toEqual([row, last]);
    expect(rowTexts(doc, table)).toEqual(["bB", "aA", "cC", "dD", "eE", "", "fF"]);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
  });

  it("moves a different row against the visible order without cleaning up another row's entries", () => {
    const { doc, table } = race();
    const row = doc.getChildren(table)[1]!;
    const order = rawChildren(doc, table);
    const untouched = order.toArray().filter((id) => id !== row);
    doc.moveTableRow(table, row, 4);
    expect(rowTexts(doc, table)).toEqual(["bB", "cC", "dD", "aA", "eE", "fF"]);
    expect(order.toArray().filter((id) => id !== row)).toEqual(untouched);
  });

  it("moves every occurrence of the target as one row and round-trips through reload and history", () => {
    const { doc, table, moved } = race();
    const before = doc.toJSON();
    const original = rawChildren(doc, table).toArray();
    const otherRows = original.filter((id) => id !== moved);
    const cells = otherRows.map((row) => rawChildren(doc, row).toArray());
    expect(() => doc.moveTableRow(table, moved, 7)).toThrow(InvalidRangeError);
    doc.moveTableRow(table, moved, 6);
    expect(rawChildren(doc, table).toArray()).toEqual([...otherRows, moved]);
    expect(otherRows.map((row) => rawChildren(doc, row).toArray())).toEqual(cells);
    expect(rowTexts(doc, table)).toEqual(["aA", "cC", "dD", "eE", "fF", "bB"]);
    const after = doc.toJSON();
    expect(loadDoc(doc.encode()).toJSON()).toEqual(after);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
    expect(rawChildren(doc, table).toArray()).toEqual(original);
    doc.redo();
    expect(doc.toJSON()).toEqual(after);
  });

  it("deduplicates the target even when it stays in the same visible slot", () => {
    const { doc, table, moved } = race();
    const before = doc.toJSON();
    doc.moveTableRow(table, moved, 0);
    expect(doc.toJSON()).toEqual(before);
    expect(rawChildren(doc, table).toArray()).toEqual(doc.getChildren(table));
  });

  it("deep-copies a row below its visible position and removes all entries of a duplicated row ID", () => {
    const { doc, table, moved, anchorRow, coveredRow } = race();
    const copy = doc.duplicateTableRow(table, anchorRow);
    expect(doc.getChildren(table).slice(3, 6)).toEqual([anchorRow, copy, coveredRow]);
    expect(rowTexts(doc, table)).toEqual(["bB", "aA", "cC", "dD", "dD", "eE", "fF"]);
    expect(doc.getChildren(copy)).not.toEqual(doc.getChildren(anchorRow));
    doc.removeTableRow(table, moved);
    expect(rawChildren(doc, table).toArray()).not.toContain(moved);
    expect(rowTexts(doc, table)).toEqual(["aA", "cC", "dD", "dD", "eE", "fF"]);
    doc.undo();
    expect(rowTexts(doc, table)).toEqual(["bB", "aA", "cC", "dD", "dD", "eE", "fF"]);
  });

  it("converts the table when removing the last visible row despite a dangling move entry", () => {
    const seed = createDoc({ id: "last-visible-row" });
    const table = seed.insertTable({ rows: [[[]], [[{ text: "remaining", marks: {} }]]] });
    const [removed, remaining] = seed.getChildren(table);
    const base = seed.encode();
    const a = loadDoc(base);
    const b = loadDoc(base);
    a.moveTableRow(table, removed!, 2);
    b.removeTableRow(table, removed!);
    a.applyUpdate(b.encode());
    const doc = loadDoc(a.encode());
    expect(rawChildren(doc, table).toArray()).toEqual([remaining, removed]);
    const before = doc.toJSON();
    doc.removeTableRow(table, remaining!);
    expect(doc.getBlock(table)).toEqual({ type: "paragraph" });
    expect(loadDoc(doc.encode()).toJSON()).toEqual(doc.toJSON());
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
  });
});

describe("merged row positions after concurrent moves", () => {
  it("rejects writes that cut the visible region without changing the table", () => {
    const { doc, table, anchorRow, coveredRow } = race(true);
    const before = doc.encode();
    expect(() => doc.insertTableRow(table, 4)).toThrow(InvalidOperationError);
    expect(() => doc.moveTableRow(table, coveredRow, 6)).toThrow(InvalidOperationError);
    expect(() => doc.duplicateTableRow(table, coveredRow)).toThrow(InvalidOperationError);
    expect(() => doc.removeTableRow(table, anchorRow)).toThrow(InvalidOperationError);
    expect(doc.encode()).toEqual(before);
    expect(doc.canUndo).toBe(false);
  });

  it("inserts just after the visible region without shifting any row it covers", () => {
    const { doc, table, anchorRow, coveredRow, last } = race(true);
    const row = doc.insertTableRow(table, 5);
    expect(doc.getChildren(table).slice(3)).toEqual([anchorRow, coveredRow, row, last]);
    expect(resolveTableGrid(doc.raw, table)?.cellAt(4, 0)?.id).toBe(doc.getChildren(anchorRow)[0]);
  });

  it("shrinks the span when removing the visible covered row and restores it on undo", () => {
    const { doc, table, anchorRow, coveredRow } = race(true);
    const before = doc.toJSON();
    const [anchor] = doc.getChildren(anchorRow);
    doc.removeTableRow(table, coveredRow);
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid?.cellAt(3, 0)).toMatchObject({ id: anchor, rowspan: 1 });
    expect(grid?.cellAt(4, 0)?.id).not.toBe(anchor);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
  });

  it("merges and splits the cells of the visible rows without editing other rows", () => {
    const { doc, table, moved, anchorRow, coveredRow } = race();
    const before = doc.toJSON();
    const movedCells = rawChildren(doc, moved).toArray();
    const [anchor] = doc.getChildren(anchorRow);
    const [covered, ...kept] = doc.getChildren(coveredRow);
    doc.mergeTableCells(table, { row: 3, col: 0 }, { row: 4, col: 0 });
    expect(rawChildren(doc, coveredRow).toArray()).toEqual(kept);
    expect(doc.getBlock(covered!)).toBeNull();
    expect(resolveTableGrid(doc.raw, table)?.cellAt(4, 0)?.id).toBe(anchor);
    const merged = doc.toJSON();
    doc.splitTableCells(table, 4, 0);
    expect(doc.getChildren(coveredRow).slice(1)).toEqual(kept);
    expect(doc.getChildren(coveredRow)).toHaveLength(3);
    expect(rawChildren(doc, moved).toArray()).toEqual(movedCells);
    expect(rowTexts(doc, table)).toEqual(["bB", "aA", "cC", "dD", "E", "fF"]);
    doc.undo();
    expect(doc.toJSON()).toEqual(merged);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
  });

  it("anchors restored cells to the visible column order rather than stale foreign cells", () => {
    const { doc, table, anchorRow, coveredRow, last } = race();
    const [first, , third] = doc.getChildren(coveredRow);
    const foreign = doc.getChildren(last)[2]!;
    doc.mergeTableCells(table, { row: 3, col: 1 }, { row: 4, col: 1 });
    const row = rawChildren(doc, coveredRow);
    row.insert(0, [foreign]);
    const before = doc.toJSON();
    doc.splitTableCells(table, 4, 1);
    const [left, restored, right] = doc.getChildren(coveredRow);
    expect([left, right]).toEqual([first, third]);
    expect(row.toArray()).toEqual([foreign, first, restored, third]);
    expect(resolveTableGrid(doc.raw, table)?.cellAt(3, 1)?.id).toBe(doc.getChildren(anchorRow)[1]);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
  });
});
