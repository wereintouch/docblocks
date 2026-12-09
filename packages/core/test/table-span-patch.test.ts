// The merged region's span over the generic attr path — the ADMIT stand: a
// `colspan` / `rowspan` patch (updateBlock) or a span removal
// (removeBlockAttr) is admitted only when the PROJECTED table grid — the
// table's current cells with the post-write span — stays valid. The generic
// path stands the span values alone (the sparse table's region import writes
// its anchor spans over it); the merge / split commands stand the structural
// change that also drops / restores the covered cells.
import { describe, expect, it } from "vitest";

import { createDoc, loadDoc, resolveTableGrid } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

const CREATED_AT = "2026-01-01T00:00:00Z";

const newDoc = (): Doc => createDoc({ id: "span-patch", createdAt: CREATED_AT });

/** A `cols`-wide table with `rows` complete rows; the row ids and the cells per row. */
function buildTable(doc: Doc, cols: number, rows: number): { table: string; rowIds: string[]; cells: string[][] } {
  const table = doc.insertBlock("table", { cols });
  const rowIds: string[] = [];
  const cells: string[][] = [];
  for (let r = 0; r < rows; r += 1) {
    const row = doc.insertBlock("table-row", undefined, { parent: table });
    rowIds.push(row);
    const rowCells: string[] = [];
    for (let c = 0; c < cols; c += 1) rowCells.push(doc.insertBlock("table-cell", undefined, { parent: row }));
    cells.push(rowCells);
  }
  return { table, rowIds, cells };
}

/** A `cols`-wide table with one cell per row (the sparse stand: the row's own cells only); the row ids and the cells. */
function buildSparseTable(
  doc: Doc,
  cols: number,
  rows: number
): { table: string; rowIds: string[]; cells: string[][] } {
  const table = doc.insertBlock("table", { cols });
  const rowIds: string[] = [];
  const cells: string[][] = [];
  for (let r = 0; r < rows; r += 1) {
    const row = doc.insertBlock("table-row", undefined, { parent: table });
    rowIds.push(row);
    const cell = doc.insertBlock("table-cell", undefined, { parent: row });
    cells.push([cell]);
  }
  return { table, rowIds, cells };
}

/** The cell's attrs (undefined when the cell carries none). */
function cellAttrs(doc: Doc, cellId: string): Record<string, unknown> | undefined {
  const block = doc.getBlock(cellId);
  if (block === null || block.type !== "table-cell") throw new Error(`not a cell: ${cellId}`);
  return block.attrs as Record<string, unknown> | undefined;
}

/** The table's column order (the grid's column set). */
function columnOrderOf(doc: Doc, tableId: string): string[] {
  const table = doc.getBlock(tableId);
  if (table === null || table.type !== "table") throw new Error(`not a table: ${tableId}`);
  return table.columnOrder;
}

describe("the generic attr path admits the span write over the projected grid that stays valid", () => {
  it("updateBlock admits a colspan patch over the row's free coordinate", () => {
    const doc = newDoc();
    const { table, cells } = buildSparseTable(doc, 2, 1);
    const anchor = cells[0]![0]!;

    doc.updateBlock(anchor, { colspan: 2 });

    expect(cellAttrs(doc, anchor)).toMatchObject({ colspan: 2 });
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid).not.toBeNull();
    expect(grid!.rows[0]!).toHaveLength(1);
    expect(grid!.rows[0]![0]!).toMatchObject({ row: 0, col: 0, colspan: 2, rowspan: 1 });
    expect(grid!.cellAt(0, 1)?.id).toBe(anchor);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    // The merged state stands reloadable (the snapshot's normalization keeps it).
    const reloaded = loadDoc(doc.encode());
    expect(cellAttrs(reloaded, anchor)).toMatchObject({ colspan: 2 });
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("updateBlock admits a rowspan patch over the free coordinate below", () => {
    const doc = newDoc();
    const { table, cells } = buildSparseTable(doc, 2, 2);
    const order = columnOrderOf(doc, table);
    const anchor = cells[0]![0]!;
    const lower = cells[1]![0]!;
    // The lower cell stands the second column: the first stands free for the span.
    doc.updateBlock(lower, { columnId: order[1]! });

    doc.updateBlock(anchor, { rowspan: 2 });

    expect(cellAttrs(doc, anchor)).toMatchObject({ rowspan: 2 });
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid).not.toBeNull();
    expect(grid!.cellAt(0, 0)?.id).toBe(anchor);
    expect(grid!.cellAt(1, 0)?.id).toBe(anchor);
    expect(grid!.cellAt(1, 1)?.id).toBe(lower);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    const reloaded = loadDoc(doc.encode());
    expect(cellAttrs(reloaded, anchor)).toMatchObject({ rowspan: 2 });
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("updateBlock admits the sparse region's import stand (the spans land over the absent covered cells)", () => {
    const doc = newDoc();
    // The import's exact write order: the cells (bound to their grid columns),
    // then the spans — the covered coordinates stand no cell at all.
    const table = doc.insertBlock("table", { cols: 3 });
    const order = columnOrderOf(doc, table);
    const row0 = doc.insertBlock("table-row", undefined, { parent: table });
    const a = doc.insertBlock("table-cell", undefined, { parent: row0 });
    const b = doc.insertBlock("table-cell", undefined, { parent: row0 });
    doc.updateBlock(b, { columnId: order[2]! }); // position 1 → the grid's third column
    const row1 = doc.insertBlock("table-row", undefined, { parent: table });
    const c = doc.insertBlock("table-cell", undefined, { parent: row1 });
    const d = doc.insertBlock("table-cell", undefined, { parent: row1 });

    doc.updateBlock(a, { colspan: 2 });
    doc.updateBlock(b, { rowspan: 2 });

    expect(doc.getChildren(row0)).toEqual([a, b]);
    expect(doc.getChildren(row1)).toEqual([c, d]);
    expect(cellAttrs(doc, a)).toMatchObject({ colspan: 2 });
    expect(cellAttrs(doc, b)).toMatchObject({ rowspan: 2 });
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid).not.toBeNull();
    expect(grid!.cellAt(0, 1)?.id).toBe(a);
    expect(grid!.cellAt(1, 2)?.id).toBe(b);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    const reloaded = loadDoc(doc.encode());
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("updateBlock admits a same-value span patch (the generic write's stand)", () => {
    const doc = newDoc();
    const { table, cells } = buildTable(doc, 2, 2);
    doc.mergeTableCells(table, { row: 0, col: 0 }, { row: 1, col: 0 });
    const before = doc.toJSON();

    // The anchor already stands rowspan 2: the no-op value stands the
    // generic path (the grid is unchanged, the write is one undo step).
    doc.updateBlock(cells[0]![0]!, { rowspan: 2 });

    expect(doc.toJSON()).toEqual(before);
    expect(cellAttrs(doc, cells[0]![0]!)).toMatchObject({ rowspan: 2 });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("removeBlockAttr admits a span removal (the single-cell stand over the free coordinate)", () => {
    const doc = newDoc();
    const { table, cells } = buildTable(doc, 2, 2);
    doc.mergeTableCells(table, { row: 0, col: 0 }, { row: 1, col: 0 });
    expect(cellAttrs(doc, cells[0]![0]!)).toMatchObject({ rowspan: 2 });

    doc.removeBlockAttr(cells[0]![0]!, "rowspan");

    expect(cellAttrs(doc, cells[0]![0]!)).not.toHaveProperty("rowspan");
    // The covered coordinate stands free (the restored cell stands the split
    // command — the generic removal stands the span only).
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid).not.toBeNull();
    expect(grid!.cellAt(1, 0)).toBeNull();
    expect(validateDoc(doc.toJSON())).toEqual([]);
    const reloaded = loadDoc(doc.encode());
    expect(cellAttrs(reloaded, cells[0]![0]!)).not.toHaveProperty("rowspan");
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("removeBlockAttr over a span-less cell is the no-op stand (the absent key stands nothing)", () => {
    const doc = newDoc();
    const { cells } = buildTable(doc, 2, 1);
    const before = doc.toJSON();
    const stamp = doc.lastUpdatedAt;
    const changes: unknown[] = [];
    const off = doc.onChange((change) => changes.push(change));

    doc.removeBlockAttr(cells[0]![0]!, "colspan");
    doc.removeBlockAttr(cells[0]![0]!, "rowspan");

    expect(changes).toEqual([]);
    expect(doc.lastUpdatedAt).toBe(stamp);
    expect(doc.toJSON()).toEqual(before);
    off();
  });
});

describe("the control: the same rectangle stands the merge / split commands (the regression)", () => {
  it("mergeTableCells applies the same rectangle the generic patch stands rejected", () => {
    const doc = newDoc();
    const { table, rowIds, cells } = buildTable(doc, 2, 2);

    // The rectangle the generic patch stands rejected over the full row —
    // the merge command stands it: the anchor carries the span, the covered
    // cell drops (the structural change the generic path refuses).
    doc.mergeTableCells(table, { row: 0, col: 0 }, { row: 1, col: 0 });
    expect(cellAttrs(doc, cells[0]![0]!)).toMatchObject({ rowspan: 2 });
    expect(doc.getChildren(rowIds[0]!)).toEqual([cells[0]![0]!, cells[0]![1]!]);
    expect(doc.getChildren(rowIds[1]!)).toEqual([cells[1]![1]!]);
    const grid = resolveTableGrid(doc.raw, table);
    expect(grid).not.toBeNull();
    expect(validateDoc(doc.toJSON())).toEqual([]);
    // The merged state stands reloadable.
    const reloaded = loadDoc(doc.encode());
    expect(cellAttrs(reloaded, cells[0]![0]!)).toMatchObject({ rowspan: 2 });
    expect(validateDoc(reloaded.toJSON())).toEqual([]);

    // The split restores the single cells (the span removal the split owns).
    doc.splitTableCells(table, 0, 0);
    expect(cellAttrs(doc, cells[0]![0]!)).not.toHaveProperty("colspan");
    expect(cellAttrs(doc, cells[0]![0]!)).not.toHaveProperty("rowspan");
    expect(doc.getChildren(rowIds[0]!)).toHaveLength(2);
    expect(doc.getChildren(rowIds[1]!)).toHaveLength(2);
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });
});
