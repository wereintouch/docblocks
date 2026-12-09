/**
 * Table column commands: insertTableColumn, removeTableColumn,
 * moveTableColumn. The cell-fan-out commands (duplicateTableColumn,
 * clearTableColumn, setTableColumnColor, setTableColumnWidth) and the
 * cell-mechanics helpers stand in column-cells (re-exported from here).
 *
 * Column identity: the table's `columnOrder` (a shared CRDT array of column
 * ids) is the single source of the column set — the column count is
 * `columnOrder.length`, never a scalar counter. Each cell carries a
 * `columnId` binding it to a column; the cells of a row stand in
 * `columnOrder` order (the cell at position i ↔ `columnOrder[i]`), so the
 * per-cell colors ride the column through an insert/remove/move/duplicate.
 *
 * Column widths are stored per column in the canonical nested
 * `attrs.columnWidths` map (columnId → width, the dual storage of
 * ./widths — mirrored to the legacy aux map for tables that predate it),
 * so a concurrent column move + width set of one column and two peers'
 * first independent width sets converge per column. The positional
 * `columnWidths` array in the JSON is derived from the map and the
 * columnOrder at read time (an absent entry stands the default width),
 * which is why these commands never move or reorder width entries — the
 * width follows its column's id.
 *
 * Removing the LAST column converts the table into a plain paragraph in
 * place (the block id and the indent stand).
 */
import * as Y from "yjs";

import { InvalidOperationError, InvalidRangeError } from "../../errors";
import { localTransact, writeBlock } from "../../layout";
import { getBlockMap, getBlocks } from "../structure";
import { columnCellOfRow, readColumnIdOf } from "./column-cells";
import {
  assertGeneratedId,
  assertIndex,
  assertInsertIndex,
  collectSubtree,
  columnOrderOf,
  convertToParagraph,
  deleteWidthEntry,
  readCellColor,
  rowsOf,
  setCellColor,
  tableOf,
} from "./common";
import {
  assertColumnInsertAllowed,
  assertColumnMoveAllowed,
  columnRemovalStand,
  shrinkColumnSpan,
} from "./region-guards";

/**
 * Inserts an empty column (a fresh column id, the default width, cells
 * without content blocks) at `at` (0 = the first column, the column count =
 * the last; appended when omitted). The new cells inherit the row colors (a
 * row's color stands on every cell of the row — an uncolored new cell would
 * break the row's band). No width entry is written: an absent key stands
 * the default width at read time.
 */
function insertTableColumn(ydoc: Y.Doc, generateId: () => string, tableId: string, at?: number): void {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const columnOrder = columnOrderOf(table, tableId);
  const cols = columnOrder.length;
  if (at !== undefined) assertInsertIndex(at, cols, "Column");
  const index = at ?? cols;
  // A column strictly inside a merged region's span would land a cell on a
  // covered coordinate; the region's edges stay insertable.
  assertColumnInsertAllowed(ydoc, tableId, index);
  // The fresh ids (the column and one cell per row) are generated and
  // checked BEFORE the first write: a reserved id from a custom generator
  // rejects the whole command with the document untouched (a mid-transaction
  // throw would leave a half-inserted column behind).
  const newColumnId = generateId();
  assertGeneratedId(newColumnId, "column");
  const rowIds = rows.toArray();
  const cellIds = rowIds.map(() => {
    const cellId = generateId();
    assertGeneratedId(cellId, "cell");
    return cellId;
  });
  localTransact(ydoc, () => {
    const blocks = getBlocks(ydoc);
    // The column identity (the single source of the column set).
    columnOrder.insert(index, [newColumnId]);
    rowIds.forEach((rowId, rowIndex) => {
      const row = getBlockMap(ydoc, rowId);
      const cells = row !== null ? (row.get("children") as Y.Array<string> | undefined) : undefined;
      if (row === null || !(cells instanceof Y.Array)) {
        throw new InvalidOperationError(`Row "${rowId}" of table "${tableId}" has no cell sequence.`);
      }
      const cellId = cellIds[rowIndex]!;
      writeBlock(blocks, cellId, { type: "table-cell", attrs: { columnId: newColumnId } });
      // The owner parent (the single CRDT-resolved ownership stand).
      const cellMap = blocks.get(cellId);
      if (cellMap instanceof Y.Map) cellMap.set("parent", rowId);
      for (const existingId of cells.toArray()) {
        const color = readCellColor(ydoc, existingId, "rowColor");
        if (color !== null) {
          setCellColor(ydoc, cellId, "rowColor", color);
          break;
        }
      }
      // The short row's length can stand below the index (the concurrent
      // row × column race residue): the new cell lands at the end (the
      // unclamped index would be a Yjs out-of-range op).
      cells.insert(Math.min(index, cells.length), [cellId]);
    });
  });
}

/**
 * Removes the column at `index` (the column id, the cells and their content,
 * in every row). The LAST column converts the table into a plain paragraph
 * (the block id and the indent stand).
 */
function removeTableColumn(ydoc: Y.Doc, tableId: string, index: number): void {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const columnOrder = columnOrderOf(table, tableId);
  const cols = columnOrder.length;
  assertIndex(index, cols, "Column");
  const columnId = columnOrder.toArray()[index]!;
  const rowIds = rows.toArray();
  // A removed column inside a region's span shrinks the span; the region's
  // own column (and any region's cell standing on it) rejects the removal.
  const regions = columnRemovalStand(ydoc, tableId, index);
  if (regions.blocking !== null) {
    throw new InvalidOperationError(
      `Column ${index} carries a merged region's cell (row ${regions.blocking.row}, columns ${regions.blocking.col}-${regions.blocking.col + regions.blocking.colspan - 1}); split the region before removing the column.`
    );
  }
  localTransact(ydoc, () => {
    const blocks = getBlocks(ydoc);
    for (const region of regions.shrink) shrinkColumnSpan(ydoc, region);
    for (const rowId of rowIds) {
      const row = getBlockMap(ydoc, rowId);
      const cells = row !== null ? (row.get("children") as Y.Array<string> | undefined) : undefined;
      if (row === null || !(cells instanceof Y.Array)) {
        throw new InvalidOperationError(`Row "${rowId}" of table "${tableId}" has no cell sequence.`);
      }
      // The row's cell of the removed column stands by its binding (a
      // positional scan would remove a foreign column's cell over a
      // leading-cell-absent short row); a short row may lack this column's
      // cell: skip it — the column op stands on the cells that exist (the
      // column identity dies in the columnOrder regardless).
      const cell = columnCellOfRow(ydoc, rowId, columnId, index);
      if (cell === null) continue;
      for (const id of collectSubtree(ydoc, cell.cellId)) blocks.delete(id);
      cells.delete(cell.position, 1);
    }
    // The column identity (the single source of the column set).
    columnOrder.delete(index, 1);
    // The width entries are per-column (the dual storage of ./widths): they
    // die with their column id in both storages.
    deleteWidthEntry(ydoc, tableId, table, columnId);
    if (cols === 1) {
      // The last column: the rows are gone — convert the table in place.
      for (const rowId of rowIds) blocks.delete(rowId);
      rows.delete(0, rows.length);
      convertToParagraph(ydoc, tableId);
    }
  });
}

/**
 * Moves the column from `fromIndex` to `toIndex` (pre-move index
 * semantics, like moveRow): the column id moves in the `columnOrder` and
 * the cells of EVERY row move with it (the colors ride the cells; the width
 * entry follows the column by id — no width op is needed).
 *
 * The cell to move stands by its `columnId` binding (the short row's
 * residue stands by id, not position — a positional scan would move a
 * foreign column's cell and shift the bindings). A legacy row (no
 * columnId bindings) keeps the positional stand. The destination index is
 * clamped to the row's length (a short row's move lands at the end — the
 * unclamped index would be a Yjs out-of-range op).
 */
function moveTableColumn(ydoc: Y.Doc, tableId: string, fromIndex: number, toIndex: number): void {
  const table = tableOf(ydoc, tableId);
  const rows = rowsOf(table, tableId);
  const columnOrder = columnOrderOf(table, tableId);
  const cols = columnOrder.length;
  assertIndex(fromIndex, cols, "Column");
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex > cols) {
    throw new InvalidRangeError(`toIndex must be an integer in [0, ${cols}] (got ${toIndex}).`);
  }
  // A move through a merged region would silently shift the region's
  // rectangle (the covered cells stand nowhere): the region locks its
  // columns until it is split.
  assertColumnMoveAllowed(ydoc, tableId, fromIndex, toIndex);
  const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
  const rowIds = rows.toArray();
  const columnId = columnOrder.toArray()[fromIndex]!;
  localTransact(ydoc, () => {
    for (const rowId of rowIds) {
      const row = getBlockMap(ydoc, rowId);
      const cells = row !== null ? (row.get("children") as Y.Array<string> | undefined) : undefined;
      if (row === null || !(cells instanceof Y.Array)) {
        throw new InvalidOperationError(`Row "${rowId}" of table "${tableId}" has no cell sequence.`);
      }
      const cellIds = cells.toArray();
      // The column's own cell (the binding stands by id); the legacy row
      // (no bindings at all) falls back to the positional stand.
      const boundIndex = cellIds.findIndex((cellId) => readColumnIdOf(ydoc, cellId) === columnId);
      const hasBindings = cellIds.some((cellId) => readColumnIdOf(ydoc, cellId) !== null);
      let sourceIndex: number | null = null;
      if (boundIndex !== -1) sourceIndex = boundIndex;
      else if (!hasBindings && fromIndex < cellIds.length) sourceIndex = fromIndex;
      // A short row (the concurrent row × column race residue) may lack
      // this column's cell: skip it — the column identity moves in the
      // columnOrder regardless.
      if (sourceIndex === null) continue;
      const movedCellId = cellIds[sourceIndex]!;
      cells.delete(sourceIndex, 1);
      cells.insert(Math.min(insertAt, cells.length), [movedCellId]);
    }
    // The column identity moves (element-level).
    columnOrder.delete(fromIndex, 1);
    columnOrder.insert(insertAt, [columnId]);
  });
}

export { clearTableColumn, duplicateTableColumn, setTableColumnColor, setTableColumnWidth } from "./column-cells";
export { insertTableColumn, moveTableColumn, removeTableColumn };
