// The merged region's span over the generic attr path — the REJECT stand:
// a `colspan` / `rowspan` patch (updateBlock) or a span removal
// (removeBlockAttr) rejects with a typed error BEFORE the first write when
// the PROJECTED table grid (the table's current cells with the post-write
// span, run through the shared buildTableGrid) cannot stand valid — a
// clamped span (a run past the table's edge or onto an occupied coordinate),
// a column collision (the covered cells standing in place) or a row
// overflow. The rejection stands zero updates, zero undo, the document
// untouched and loadable.
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidAttrsError, createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

const CREATED_AT = "2026-01-01T00:00:00Z";

const newDoc = (): Doc => createDoc({ id: "span-patch-reject", createdAt: CREATED_AT });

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

/** The cell's attrs (undefined when the cell carries none). */
function cellAttrs(doc: Doc, cellId: string): Record<string, unknown> | undefined {
  const block = doc.getBlock(cellId);
  if (block === null || block.type !== "table-cell") throw new Error(`not a cell: ${cellId}`);
  return block.attrs as Record<string, unknown> | undefined;
}

const expectThrows = (fn: () => unknown, ctor: new (message: string) => Error): Error => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ctor);
    return error as Error;
  }
  throw new Error("expected the command to throw");
};

/** The rejected write's stand: zero updates, the document untouched and loadable. */
function expectRejectedWrite(doc: Doc, before: ReturnType<Doc["toJSON"]>): void {
  expect(validateDoc(doc.toJSON())).toEqual([]);
  expect(doc.toJSON()).toEqual(before);
  // The snapshot stands reloadable (the guard's point: the live document
  // never turns unloadable).
  expect(validateDoc(fromJSON(doc.toJSON()).toJSON())).toEqual([]);
  const reloaded = loadDoc(doc.encode());
  expect(reloaded.toJSON()).toEqual(before);
  expect(validateDoc(reloaded.toJSON())).toEqual([]);
}

describe("the generic attr path rejects the span write the projected grid cannot stand (before the first write)", () => {
  it("updateBlock rejects a span patch over the full row's stand (the covered cell stands in place)", () => {
    const doc = newDoc();
    const { rowIds, cells } = buildTable(doc, 2, 1);
    const before = doc.toJSON();
    const stamp = doc.lastUpdatedAt;
    const changes: unknown[] = [];
    const off = doc.onChange((change) => changes.push(change));

    // The row stands full: the covered cell stands in place over the write
    // — the projected grid collides (and overflows) over it.
    expectThrows(() => doc.updateBlock(cells[0]![0]!, { colspan: 2 }), InvalidAttrsError);

    // Zero updates: no event, no stamp, the row stands intact.
    expect(changes).toEqual([]);
    expect(doc.lastUpdatedAt).toBe(stamp);
    expect(doc.getChildren(rowIds[0]!)).toEqual(cells[0]);
    expectRejectedWrite(doc, before);
    // The rejection stands no undo step: the inverse of the last build step
    // (the last cell's insert) is the next undo.
    doc.undo();
    expect(doc.getChildren(rowIds[0]!)).toEqual(cells[0]!.slice(0, -1));
    off();
  });

  it("updateBlock rejects a span patch past the table's edge (the clamped stand)", () => {
    const doc = newDoc();
    const { cells } = buildTable(doc, 2, 1);
    const before = doc.toJSON();
    const changes: unknown[] = [];
    const off = doc.onChange((change) => changes.push(change));

    // The registry stands the value (an integer >= 1); the projected grid
    // does not: the span runs past the table's edge onto the row's standing cell.
    expectThrows(() => doc.updateBlock(cells[0]![0]!, { colspan: 3 }), InvalidAttrsError);

    expect(changes).toEqual([]);
    expectRejectedWrite(doc, before);
    off();
  });

  it("removeBlockAttr rejects a span removal while the table's grid is invalid (the projected grid must stand valid)", () => {
    const doc = newDoc();
    const { table, cells } = buildTable(doc, 2, 2);
    // The region the removal would stand (the merge command stands the
    // anchor's span and drops the covered cell).
    doc.mergeTableCells(table, { row: 0, col: 0 }, { row: 1, col: 0 });
    // A racing merge's stale span (the escape hatch writes what the race can
    // leave behind): the neighbour's colspan runs past the table's edge —
    // the grid stands invalid until it stands valid again.
    const blocks = doc.raw.getMap<Y.Map<unknown>>("blocks");
    const attrs = (blocks.get(cells[0]![1]!) as Y.Map<unknown>).get("attrs") as Y.Map<unknown>;
    attrs.set("colspan", 2);
    expect(validateDoc(doc.toJSON())).not.toEqual([]);
    const before = doc.toJSON();

    // The removal's projection stands the stale clamped span: the projected
    // grid is not valid, the removal rejects (it stands the value alone).
    expectThrows(() => doc.removeBlockAttr(cells[0]![0]!, "rowspan"), InvalidAttrsError);

    expect(cellAttrs(doc, cells[0]![0]!)).toMatchObject({ rowspan: 2 });
    expect(doc.toJSON()).toEqual(before);
  });
});
