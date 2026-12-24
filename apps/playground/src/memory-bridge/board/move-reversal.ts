import type { Column } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import type { MemoryReversal } from "../history";
import type { MemoryRow, MemoryTable } from "../models";
import { nextRevision, nowInstant, rowWireOf } from "../rows";
import { clone, deepEqual } from "../utils";

interface OrderState {
  id: string;
  key: number;
  writes: number | undefined;
  deletedAt: number | null;
}

interface CellState {
  present: boolean;
  value: unknown;
  writes: number | undefined;
}

function orderState(table: MemoryTable): OrderState[] {
  return table.rows.map((row) => ({
    id: row.id,
    key: row.orderKey,
    writes: row.orderWrites,
    deletedAt: row.deletedAt,
  }));
}

function cellState(row: MemoryRow, columnId: string): CellState {
  const value = row.cells[columnId];
  return {
    present: Object.hasOwn(row.cells, columnId),
    value: value === undefined ? undefined : clone(value),
    writes: row.cellWrites?.[columnId],
  };
}

function moveReversal(
  tables: ReadonlyMap<string, MemoryTable>,
  rowId: string,
  columnId: string,
  column: Column,
  fromCell: CellState,
  toCell: CellState,
  fromOrder: OrderState[] | null,
  toOrder: OrderState[] | null,
  invalidate: boolean
): MemoryReversal {
  return (table) => {
    const row = table.rows.find((entry) => entry.id === rowId && entry.deletedAt === null);
    const currentOrder = fromOrder?.find((entry) => entry.id === rowId);
    const targetOrder = toOrder?.find((entry) => entry.id === rowId);
    const changedCell = !deepEqual(fromCell, toCell);
    const changedOrder = fromOrder !== null && toOrder !== null && !deepEqual(fromOrder, toOrder);
    const catalog = column.reference && tables.get(column.reference.tableId);
    if (
      !row ||
      !deepEqual(
        table.columns.find((entry) => entry.id === columnId),
        column
      ) ||
      !deepEqual(cellState(row, columnId), fromCell) ||
      (changedCell &&
        toCell.value != null &&
        (typeof toCell.value !== "string" ||
          !catalog?.rows.some((option) => option.id === toCell.value && option.deletedAt === null))) ||
      (fromOrder !== null &&
        (invalidate
          ? !deepEqual(orderState(table), fromOrder)
          : !deepEqual(
              orderState(table).find((entry) => entry.id === rowId),
              currentOrder
            ))) ||
      (changedOrder &&
        !invalidate &&
        table.rows.some((entry) => entry.id !== rowId && entry.orderKey === targetOrder?.key))
    ) {
      throw new BridgeError("conflict", "The inverse no longer applies.", {
        details: { reason: "inverse_precondition_failed" },
      });
    }
    if (changedCell) {
      if (toCell.present) row.cells[columnId] = clone(toCell.value);
      else delete row.cells[columnId];
      const writes = (row.cellWrites ??= {});
      if (toCell.writes === undefined) delete writes[columnId];
      else writes[columnId] = toCell.writes;
    }
    if (changedOrder) {
      for (const target of invalidate ? toOrder : [targetOrder!]) {
        const affected = table.rows.find((entry) => entry.id === target.id)!;
        affected.orderKey = target.key;
        affected.orderWrites = target.writes;
      }
    }
    const next = moveReversal(tables, rowId, columnId, column, toCell, fromCell, toOrder, fromOrder, invalidate);
    if (!changedCell && !changedOrder) return next;
    row.revision = nextRevision(table);
    row.updatedAt = nowInstant();
    return {
      revisions: { [row.id]: row.revision },
      events: [{ type: changedCell ? "row.updated" : "row.moved", payload: { row: rowWireOf(table, row) } }],
      invalidate,
      next,
    };
  };
}

export { cellState, moveReversal, orderState };
