import { describe, expect, it } from "vitest";

import { createDoc } from "../src/core";
import type { Doc } from "../src/core";
import { changeBlockType } from "../src/core/commands";
import { undoManagerOf } from "../src/core/history";

/**
 *acceptance: every id a table command generates (the table's column ids,
 * the standalone column insert's column and cell ids, the row insert's row
 * and cell ids, the duplicate's fresh column and cell ids, the split's
 * restored cell ids) is checked BEFORE the first write: a reserved id from
 * a custom generator rejects the whole command with the document untouched
 * — no partial column/cell, no wire update, no undo step.
 */
describe("table commands prevalidate their generated ids", () => {
  /** A generator that mints the reserved id at the Nth call (1-based). */
  const reservedAt = (n: number) => {
    let minted = 0;
    let reserved = true;
    const generateId = (): string => {
      minted += 1;
      return reserved && minted === n ? "__proto__" : `id${minted}`;
    };
    return { generateId, release: () => (reserved = false) };
  };

  /** The doc's outbound update count (the rejection must send nothing). */
  const countUpdates = (doc: Doc): (() => number) => {
    let updates = 0;
    doc.raw.on("update", () => updates++);
    return () => updates;
  };

  /** A doc with an explicit-id two-column table (calls 1–2: the column ids). */
  const withTable = (generateId: () => string): { doc: Doc; table: string } => {
    const doc = createDoc({ id: "d1", generateId });
    const table = doc.insertBlock("table", { cols: 2 }, { id: "tbl" });
    return { doc, table };
  };

  /** The rejection leaves the document untouched (JSON, updates, undo stack). */
  const expectUntouched = (doc: Doc, before: ReturnType<Doc["toJSON"]>, updates: () => number, depth: number): void => {
    expect(doc.toJSON()).toEqual(before);
    expect(updates()).toBe(0);
    // No undo step stands for the rejected command: the undo depth is the
    // pre-command one (a mid-transaction throw would capture a step).
    expect(undoManagerOf(doc.raw).undoStack.length).toBe(depth);
  };

  /** The current undo-stack depth (the baseline of expectUntouched). */
  const undoDepth = (doc: Doc): number => undoManagerOf(doc.raw).undoStack.length;

  it("insertBlock(table) rejects a reserved generated column id before any write", () => {
    // Call 1: the table's block id; call 2: the first column (reserved).
    const { generateId, release } = reservedAt(2);
    const doc = createDoc({ id: "d1", generateId });
    const before = doc.toJSON();
    const updates = countUpdates(doc);
    expect(() => doc.insertBlock("table", { cols: 2 })).toThrow(/reserved/);
    expectUntouched(doc, before, updates, undoDepth(doc));
    // The generator recovers: the same doc inserts the table cleanly.
    release();
    const table = doc.insertBlock("table", { cols: 2 });
    expect(doc.getBlock(table)?.type).toBe("table");
  });

  it("insertTableColumn rejects a reserved column id before any write", () => {
    // Calls 1–2: the table's columns; 3: the row; 4–5: the cells;
    // 6: the standalone insert's fresh column id (reserved).
    const { generateId, release } = reservedAt(6);
    const { doc, table } = withTable(generateId);
    doc.insertTableRow(table);
    const before = doc.toJSON();
    const updates = countUpdates(doc);
    const depth = undoDepth(doc);
    expect(() => doc.insertTableColumn(table, 1)).toThrow(/reserved/);
    expectUntouched(doc, before, updates, depth);
    release();
    doc.insertTableColumn(table, 1);
    expect(doc.getBlock(table)).not.toBeNull();
  });

  it("insertTableColumn rejects a reserved cell id before any write", () => {
    // Call 6 stands the fresh column (fine); call 7 the first row's cell
    // (reserved): the column write must not stand either.
    const { generateId, release } = reservedAt(7);
    const { doc, table } = withTable(generateId);
    doc.insertTableRow(table);
    const before = doc.toJSON();
    const updates = countUpdates(doc);
    const depth = undoDepth(doc);
    expect(() => doc.insertTableColumn(table, 1)).toThrow(/reserved/);
    expectUntouched(doc, before, updates, depth);
    release();
    doc.insertTableColumn(table, 1);
    expect(doc.getBlock(table)).not.toBeNull();
  });

  it("insertTableRow rejects a reserved row and a reserved cell id before any write", () => {
    // Calls 1–2: the columns; 3: the row insert's row id; 4: its first cell.
    for (const reservedAtCall of [3, 4]) {
      const { generateId, release } = reservedAt(reservedAtCall);
      const { doc, table } = withTable(generateId);
      const before = doc.toJSON();
      const updates = countUpdates(doc);
      const depth = undoDepth(doc);
      expect(() => doc.insertTableRow(table)).toThrow(/reserved/);
      expectUntouched(doc, before, updates, depth);
      release();
      doc.insertTableRow(table);
      expect(doc.getBlock(table)).not.toBeNull();
    }
  });

  it("duplicateTableColumn rejects a reserved column and cell id before any write", () => {
    // Calls 1–2: the columns; 3: the row; 4–5: the cells;
    // 6: the duplicate's fresh column; 7: the first row's copied cell.
    for (const reservedAtCall of [6, 7]) {
      const { generateId, release } = reservedAt(reservedAtCall);
      const { doc, table } = withTable(generateId);
      doc.insertTableRow(table);
      const before = doc.toJSON();
      const updates = countUpdates(doc);
      const depth = undoDepth(doc);
      expect(() => doc.duplicateTableColumn(table, 0)).toThrow(/reserved/);
      expectUntouched(doc, before, updates, depth);
      release();
      doc.duplicateTableColumn(table, 0);
      expect(doc.getBlock(table)).not.toBeNull();
    }
  });

  it("changeBlockType(table) rejects the missing id generator before any write", () => {
    // The table transition mints one column id per initial column: without
    // the generator the command rejects BEFORE the first write (a
    // mid-transaction throw would leave a half-converted table behind).
    const doc = createDoc({ id: "d1" });
    const target = doc.insertBlock("divider");
    const before = doc.toJSON();
    const updates = countUpdates(doc);
    const depth = undoDepth(doc);
    expect(() => changeBlockType(doc.raw, undefined, target, "table", undefined)).toThrow(/id generator/);
    expect(() => changeBlockType(doc.raw, () => "constructor", target, "table", undefined)).toThrow(/reserved/);
    expectUntouched(doc, before, updates, depth);
  });

  it("splitTableCells rejects a reserved restored cell id before any write", () => {
    // Explicit ids everywhere up to the split; the table insert mints the
    // two column ids (calls 1–2), the split mints the restored cells
    // (calls 3–5; call 4 reserved).
    const { generateId, release } = reservedAt(4);
    const doc = createDoc({ id: "d1", generateId });
    const table = doc.insertBlock("table", { cols: 2 }, { id: "tbl" });
    const rowA = doc.insertBlock("table-row", undefined, { parent: table, id: "r1" });
    const rowB = doc.insertBlock("table-row", undefined, { parent: table, id: "r2" });
    doc.insertBlock("table-cell", undefined, { parent: rowA, id: "x1" });
    doc.insertBlock("table-cell", undefined, { parent: rowA, id: "x2" });
    doc.insertBlock("table-cell", undefined, { parent: rowB, id: "x3" });
    doc.insertBlock("table-cell", undefined, { parent: rowB, id: "x4" });
    doc.mergeTableCells(table, { row: 0, col: 0 }, { row: 1, col: 1 });
    const before = doc.toJSON();
    const updates = countUpdates(doc);
    const depth = undoDepth(doc);
    expect(() => doc.splitTableCells(table, 0, 0)).toThrow(/reserved/);
    expectUntouched(doc, before, updates, depth);
    release();
    doc.splitTableCells(table, 0, 0);
    expect(doc.getBlock(table)).not.toBeNull();
  });
});
