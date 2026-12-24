import * as Y from "yjs";

import { InvalidOperationError } from "../errors";
import { columnIdsOf } from "../layout";
import { readChildren, resolveTableGrid } from "../read";
import { findParent, getBlockMap } from "./structure";

interface CellPosition {
  columnId: string;
  index: number;
}

/** Finds a free column without changing any existing cell's binding or order. */
function insertTableCellPosition(
  ydoc: Y.Doc,
  rowId: string,
  childIds: readonly string[],
  after: string | undefined,
  index: number
): CellPosition {
  const tableId = findParent(ydoc, rowId);
  const order = tableId === null ? undefined : getBlockMap(ydoc, tableId)?.get("columnOrder");
  if (tableId === null || !(order instanceof Y.Array)) {
    throw new InvalidOperationError(`Row "${rowId}" is not a child of a table with a valid column order.`);
  }
  const columnIds = columnIdsOf(order);
  const cells = readChildren(ydoc, rowId);
  if (cells.length >= columnIds.length) {
    throw new InvalidOperationError(
      `Row "${rowId}" already has ${cells.length} of ${columnIds.length} cells; the row is full.`
    );
  }

  const rowIndex = readChildren(ydoc, tableId).indexOf(rowId);
  const grid = resolveTableGrid(ydoc, tableId);
  const anchors = grid?.rows[rowIndex];
  if (grid === null || anchors === undefined) {
    throw new InvalidOperationError(`Row "${rowId}" does not have a position in table "${tableId}".`);
  }
  if (
    columnIds.some((_, col) => {
      const anchor = grid.cellAt(rowIndex, col);
      return anchor !== null && (anchor.rowspan > 1 || anchor.colspan > 1);
    })
  ) {
    throw new InvalidOperationError(
      `Row "${rowId}" stands in a merged region; split the region before inserting a cell.`
    );
  }

  // Prefer appending. An explicit sibling restricts placement to the gap before its next sibling.
  let first = (anchors.at(-1)?.col ?? -1) + 1;
  let end = columnIds.length;
  if (after !== undefined) {
    const anchor = anchors.find((cell) => cell.id === after);
    if (anchor === undefined) {
      throw new InvalidOperationError(`Cell "${after}" does not have a column in row "${rowId}".`);
    }
    first = anchor.col + 1;
    const nextId = cells[cells.indexOf(after) + 1];
    end = anchors.find((cell) => cell.id === nextId)?.col ?? end;
  }

  const freeColumn = (start: number, stop: number): number =>
    columnIds.findIndex((_, col) => col >= start && col < stop && grid.cellAt(rowIndex, col) === null);
  let column = freeColumn(first, end);
  if (column === -1 && after === undefined) column = freeColumn(0, first);
  const columnId = columnIds[column];
  if (columnId === undefined) {
    throw new InvalidOperationError(`Row "${rowId}" has no free column at the requested position.`);
  }
  if (after !== undefined) return { columnId, index };
  const next = anchors.find((cell) => cell.col > column);
  return { columnId, index: next === undefined ? childIds.length : childIds.indexOf(next.id) };
}

export { insertTableCellPosition };
