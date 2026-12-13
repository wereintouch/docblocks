/**
 * Table column commands: insertTableColumn, removeTableColumn,
 * moveTableColumn. The cell-fan-out commands (duplicateTableColumn,
 * clearTableColumn, setTableColumnColor, setTableColumnWidth) and the
 * cell-mechanics helpers stand in column-cells (re-exported from here).
 *
 * Column identity: the table's `columnOrder` (a shared CRDT array of column
 * ids) is the single source of the column set. Positions count only the
 * first occurrence of each column ID. Each cell carries a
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
import { columnIdsOf, localTransact, writeBlock } from "../../layout";
import { recordColumnRemoval } from "../../layout/column-removals";
import { readChildren } from "../../read";
import { getBlockMap, getBlocks } from "../structure";
import { columnCellOfRow, rowCellsInColumnOrder } from "./column-cells";
import {
  assertGeneratedId,
  assertIndex,
  assertInsertIndex,
  clearBlockChildren,
  collectSubtree,
  columnOrderOf,
  convertLastColumnToParagraph,
  deleteOrderEntries,
  deleteWidthEntry,
  insertOrderEntry,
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
  const columnOrder = columnOrderOf(table, tableId);
  const columnIds = columnIdsOf(columnOrder);
  if (at !== undefined) assertInsertIndex(at, columnIds.length, "Column");
  const index = at ?? columnIds.length;
  // A column strictly inside a merged region's span would land a cell on a
  // covered coordinate; the region's edges stay insertable.
  assertColumnInsertAllowed(ydoc, tableId, index);
  // The fresh ids (the column and one cell per row) are generated and
  // checked BEFORE the first write: a reserved id from a custom generator
  // rejects the whole command with the document untouched (a mid-transaction
  // throw would leave a half-inserted column behind).
  const newColumnId = generateId();
  assertGeneratedId(newColumnId, "column");
  const rowIds = readChildren(ydoc, tableId);
  const cellIds = rowIds.map(() => {
    const cellId = generateId();
    assertGeneratedId(cellId, "cell");
    return cellId;
  });
  localTransact(ydoc, () => {
    const blocks = getBlocks(ydoc);
    insertOrderEntry(columnOrder, newColumnId, columnIds[index]);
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
      for (const existingId of readChildren(ydoc, rowId)) {
        const color = readCellColor(ydoc, existingId, "rowColor");
        if (color !== null) {
          setCellColor(ydoc, cellId, "rowColor", color);
          break;
        }
      }
      insertOrderEntry(cells, cellId, nextCellInColumnOrder(ydoc, rowId, columnIds, index));
    });
  });
}

/**
 * Removes the column at `index` (the column id, the cells and their content,
 * in every row). The LAST column converts the table into a plain paragraph
 * (the block id and the indent stand).
 */
function removeTableColumn(ydoc: Y.Doc, generateId: () => string, tableId: string, index: number): void {
  const table = tableOf(ydoc, tableId);
  rowsOf(table, tableId);
  const columnOrder = columnOrderOf(table, tableId);
  const columnIds = columnIdsOf(columnOrder);
  assertIndex(index, columnIds.length, "Column");
  const columnId = columnIds[index]!;
  const rowIds = readChildren(ydoc, tableId);
  // A removed column inside a region's span shrinks the span; the region's
  // own column (and any region's cell standing on it) rejects the removal.
  const regions = columnRemovalStand(ydoc, tableId, index);
  if (regions.blocking !== null) {
    throw new InvalidOperationError(
      `Column ${index} carries a merged region's cell (row ${regions.blocking.row}, columns ${regions.blocking.col}-${regions.blocking.col + regions.blocking.colspan - 1}); split the region before removing the column.`
    );
  }
  const lastColumn = columnIds.length === 1;
  const paragraphId = lastColumn ? generateId() : undefined;
  if (paragraphId !== undefined) {
    assertGeneratedId(paragraphId, "block");
    if (!paragraphId || getBlocks(ydoc).has(paragraphId))
      throw new InvalidOperationError("Expected a fresh paragraph ID.");
  }
  localTransact(ydoc, () => {
    const blocks = getBlocks(ydoc);
    for (const region of regions.shrink) shrinkColumnSpan(ydoc, region);
    for (const rowId of rowIds) {
      if (lastColumn) {
        // Keep the row and its sequence as anchors for cells concurrently
        // inserted into a new column. Only the known cells are removed.
        clearBlockChildren(ydoc, rowId);
        continue;
      }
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
      deleteOrderEntries(cells, cell.cellId);
    }
    deleteOrderEntries(columnOrder, columnId);
    // The width entries are per-column (the dual storage of ./widths): they
    // die with their column id in both storages.
    deleteWidthEntry(ydoc, tableId, table, columnId);
    recordColumnRemoval(ydoc, tableId, columnId, lastColumn);
    if (paragraphId !== undefined) convertLastColumnToParagraph(ydoc, table, tableId, paragraphId);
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
 * columnId bindings) falls back to visible cell positions.
 */
function moveTableColumn(ydoc: Y.Doc, tableId: string, fromIndex: number, toIndex: number): void {
  const table = tableOf(ydoc, tableId);
  const columnOrder = columnOrderOf(table, tableId);
  const columnIds = columnIdsOf(columnOrder);
  const cols = columnIds.length;
  assertIndex(fromIndex, cols, "Column");
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex > cols) {
    throw new InvalidRangeError(`toIndex must be an integer in [0, ${cols}] (got ${toIndex}).`);
  }
  // A move through a merged region would silently shift the region's
  // rectangle (the covered cells stand nowhere): the region locks its
  // columns until it is split.
  assertColumnMoveAllowed(ydoc, tableId, fromIndex, toIndex);
  const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
  const rowIds = readChildren(ydoc, tableId);
  const columnId = columnIds[fromIndex]!;
  const remainingColumns = columnIds.filter((id) => id !== columnId);
  localTransact(ydoc, () => {
    for (const rowId of rowIds) {
      const row = getBlockMap(ydoc, rowId);
      const cells = row !== null ? (row.get("children") as Y.Array<string> | undefined) : undefined;
      if (row === null || !(cells instanceof Y.Array)) {
        throw new InvalidOperationError(`Row "${rowId}" of table "${tableId}" has no cell sequence.`);
      }
      const cell = columnCellOfRow(ydoc, rowId, columnId, fromIndex);
      if (cell === null) continue;
      deleteOrderEntries(cells, cell.cellId);
      insertOrderEntry(cells, cell.cellId, nextCellInColumnOrder(ydoc, rowId, remainingColumns, insertAt));
    }
    deleteOrderEntries(columnOrder, columnId);
    insertOrderEntry(columnOrder, columnId, remainingColumns[insertAt]);
  });
}

/** Sparse rows may skip the immediate next column. */
function nextCellInColumnOrder(
  ydoc: Y.Doc,
  rowId: string,
  columnIds: readonly string[],
  position: number
): string | undefined {
  return rowCellsInColumnOrder(ydoc, rowId, columnIds).find(
    (cellId, index) => index >= position && cellId !== undefined
  );
}

export { clearTableColumn, duplicateTableColumn, setTableColumnColor, setTableColumnWidth } from "./column-cells";
export { insertTableColumn, moveTableColumn, removeTableColumn };
