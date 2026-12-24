/**
 * Table row commands: insertTableRow, removeTableRow, moveTableRow,
 * duplicateTableRow, clearTableRow, setTableRowColor. Rows and cells are
 * blocks (unlike the database's data rows), so the commands compose the
 * layout primitives inside one local transaction: one command is one update
 * and one undo step.
 *
 * Removing the LAST row converts the table into a plain paragraph in place
 * (the children are gone by then; the indent attr stands).
 */
import * as Y from "yjs";

import { DetachedBlockError, InvalidOperationError, InvalidRangeError } from "../../errors";
import { columnIdsOf, localTransact, writeBlock } from "../../layout";
import { readChildren } from "../../read";
import { removeBlock } from "../blocks";
import { getBlocks } from "../structure";
import { rowCellsInColumnOrder } from "./column-cells";
import {
  assertCellColor,
  assertGeneratedId,
  assertInsertIndex,
  cellsOf,
  clearBlockChildren,
  columnOrderOf,
  convertToParagraph,
  deleteOrderEntries,
  insertOrderEntry,
  readCellColor,
  rowOf,
  rowsOf,
  setCellColor,
  snapshotSubtree,
  tableOf,
  writeSubtreeCopy,
} from "./common";
import {
  assertRowDuplicateAllowed,
  assertRowInsertAllowed,
  assertRowMoveAllowed,
  rowRemovalStand,
  shrinkRowSpan,
} from "./region-guards";

/**
 * Inserts an empty row (cells without content blocks — an empty cell has
 * no data until a paragraph is placed in it) at `at` (0 = the first row,
 * the row count = the last; appended when omitted) and returns the row id.
 * The new cells inherit the column colors (a column's color stands on every
 * cell of the column — an uncolored new cell would break the column's
 * band).
 */
function insertTableRow(ydoc: Y.Doc, generateId: () => string, tableId: string, at?: number): string {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const columnIds = columnIdsOf(columnOrderOf(table, tableId));
  const cols = columnIds.length;
  const rowIds = readChildren(ydoc, tableId);
  if (at !== undefined) assertInsertIndex(at, rowIds.length, "Row");
  const index = at ?? rowIds.length;
  // A row strictly inside a merged region's row span would land its cells on
  // covered coordinates; the region's edges stay insertable.
  assertRowInsertAllowed(ydoc, tableId, index);
  const rowId = generateId();
  // The fresh ids are checked BEFORE the first write (a reserved id from a
  // custom generator rejects the whole insert, the document untouched).
  assertGeneratedId(rowId, "row");
  const cellIds = Array.from({ length: cols }, () => {
    const cellId = generateId();
    assertGeneratedId(cellId, "cell");
    return cellId;
  });
  localTransact(ydoc, () => {
    const blocks = getBlocks(ydoc);
    const columnColors = Array<string | null>(cols).fill(null);
    for (const existingRowId of rowIds) {
      rowCellsInColumnOrder(ydoc, existingRowId, columnIds).forEach((cell, ci) => {
        if (cell !== undefined && columnColors[ci] === null) {
          columnColors[ci] = readCellColor(ydoc, cell, "columnColor");
        }
      });
    }
    cellIds.forEach((cellId, ci) => {
      writeBlock(blocks, cellId, { type: "table-cell", attrs: { columnId: columnIds[ci]! } });
      // The owner parent (the single CRDT-resolved ownership stand).
      const cellMap = blocks.get(cellId);
      if (cellMap instanceof Y.Map) cellMap.set("parent", rowId);
      const color = columnColors[ci]!;
      if (color !== null) setCellColor(ydoc, cellId, "columnColor", color);
    });
    writeBlock(blocks, rowId, { type: "table-row", children: cellIds });
    const rowMap = blocks.get(rowId);
    if (rowMap instanceof Y.Map) rowMap.set("parent", tableId);
    insertOrderEntry(rows, rowId, rowIds[index]);
  });
  return rowId;
}

function rowIndexOf(rowIds: readonly string[], tableId: string, rowId: string): number {
  const index = rowIds.indexOf(rowId);
  if (index === -1) throw new DetachedBlockError(`Row "${rowId}" is not a child of table "${tableId}".`);
  return index;
}

/**
 * Removes a row and its cells. The LAST row converts the table into a
 * plain paragraph (the block id and the indent stand).
 */
function removeTableRow(ydoc: Y.Doc, tableId: string, rowId: string): void {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const rowIds = readChildren(ydoc, tableId);
  const index = rowIndexOf(rowIds, tableId, rowId);
  // A removed row inside a region's row span shrinks the span; the region's
  // own row rejects the removal.
  const regions = rowRemovalStand(ydoc, tableId, index);
  if (regions.blocking !== null) {
    throw new InvalidOperationError(
      `Row ${index} carries a merged region's cell (rows ${regions.blocking.row}-${regions.blocking.row + regions.blocking.rowspan - 1}); split the region before removing the row.`
    );
  }
  localTransact(ydoc, () => {
    for (const region of regions.shrink) shrinkRowSpan(ydoc, region);
    removeBlock(ydoc, rowId);
    if (rowIds.length === 1) {
      // Conversion requires an empty raw sequence, including any invisible entries left by a race.
      if (rows.length > 0) rows.delete(0, rows.length);
      convertToParagraph(ydoc, tableId);
    }
  });
}

/**
 * Moves a row to `toIndex` (pre-move index semantics, like moveRow):
 * `toIndex` is the index in the PRE-move order; the end index appends.
 */
function moveTableRow(ydoc: Y.Doc, tableId: string, rowId: string, toIndex: number): void {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const rowIds = readChildren(ydoc, tableId);
  const fromIndex = rowIndexOf(rowIds, tableId, rowId);
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex > rowIds.length) {
    throw new InvalidRangeError(`toIndex must be an integer in [0, ${rowIds.length}] (got ${toIndex}).`);
  }
  // A move through a merged region would shift the region's rectangle.
  assertRowMoveAllowed(ydoc, tableId, fromIndex, toIndex);
  // The target slot is before its current row, skipping the row being moved.
  const before = rowIds[toIndex === fromIndex ? toIndex + 1 : toIndex];
  localTransact(ydoc, () => {
    deleteOrderEntries(rows, rowId);
    insertOrderEntry(rows, rowId, before);
  });
}

/**
 * Duplicates a row right below it: the cells are deep-copied (the child
 * paragraphs with their runs and attrs, the cell attrs incl. the colors).
 * Returns the new row id.
 */
function duplicateTableRow(ydoc: Y.Doc, generateId: () => string, tableId: string, rowId: string): string {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const rowIds = readChildren(ydoc, tableId);
  const fromIndex = rowIndexOf(rowIds, tableId, rowId);
  assertRowDuplicateAllowed(ydoc, tableId, fromIndex);
  const snap = snapshotSubtree(ydoc, generateId, rowId);
  for (const id of snap.newIds) assertGeneratedId(id, "cell");
  let newRowId = "";
  localTransact(ydoc, () => {
    newRowId = writeSubtreeCopy(ydoc, snap);
    insertOrderEntry(rows, newRowId, rowIds[fromIndex + 1]);
  });
  return newRowId;
}

function visibleRowCells(ydoc: Y.Doc, tableId: string, rowId: string): string[] {
  const table = tableOf(ydoc, tableId);
  cellsOf(rowOf(ydoc, tableId, table, rowId), tableId, rowId);
  return readChildren(ydoc, rowId);
}

/** Clears the content of each visible cell in a row. */
function clearTableRow(ydoc: Y.Doc, tableId: string, rowId: string): void {
  const cellIds = visibleRowCells(ydoc, tableId, rowId);
  localTransact(ydoc, () => {
    for (const cellId of cellIds) clearBlockChildren(ydoc, cellId);
  });
}

/** Sets (or removes, `null`) the row color on each visible cell. */
function setTableRowColor(ydoc: Y.Doc, tableId: string, rowId: string, color: string | null): void {
  const cellIds = visibleRowCells(ydoc, tableId, rowId);
  if (color !== null) assertCellColor("rowColor", color, tableId);
  localTransact(ydoc, () => {
    for (const cellId of cellIds) setCellColor(ydoc, cellId, "rowColor", color);
  });
}

export { clearTableRow, duplicateTableRow, insertTableRow, moveTableRow, removeTableRow, setTableRowColor };
