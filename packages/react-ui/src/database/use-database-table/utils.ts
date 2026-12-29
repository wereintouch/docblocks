/** The database table hook's pure helpers: the cell-value equality, the
 *  wire → grid shapes' mapping (the column's reference / number display to
 *  the flat stand), the write's context stand, and the structured error's
 *  code. */
import { isBridgeError } from "../bridge";
import type {
  BridgeColumn,
  BridgeErrorCode,
  BridgeTableDescription,
  Column,
  MutationContext,
  QuerySemantics,
  RowWire,
  TableDescription,
} from "../bridge";
import type { DatabaseTableRow, RefCell } from "./models";
import { terminalCode } from "./mutation-recovery";

/** The cell-value equality (null / undefined stand as the empty cell).
 *  The composite value (the multi-select's array) stands the element-wise
 *  stand: the same content over a fresh array instance is NOT a change
 *  (the identity stand would commit the no-op and push the undo entry). */
function cellValueEqual(current: unknown, next: unknown): boolean {
  if (current === undefined || current === null) return next === undefined || next === null;
  if (Array.isArray(current) && Array.isArray(next)) {
    return current.length === next.length && current.every((value, index) => value === next[index]);
  }
  return current === next;
}

/** The wire row over the grid's row stand (the cells + the row's system
 *  instants; an absent instant stands the empty system column; the
 *  computed column's error's stand stands the `cellErrors`' entries). */
function rowOfWire(row: RowWire): DatabaseTableRow {
  return {
    rowId: row.id,
    cells: { ...row.cells },
    ...(row.cellErrors !== undefined ? { cellErrors: { ...row.cellErrors } } : {}),
    ...(row.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
    ...(row.updatedAt !== undefined ? { updatedAt: row.updatedAt } : {}),
  };
}

/** The wire column's grid stand: the reference relation maps to the
 *  `refKind` / `refTableId` / `refMany` / `refDisplayColumn`, the number
 *  display's nested object stands the flat fields. */
function columnToGrid(column: Column, semantics?: QuerySemantics): BridgeColumn {
  const bridge: BridgeColumn = {
    id: column.id,
    name: column.name,
    type: column.type,
    ...(column.rating && { rating: { ...column.rating } }),
    ...(semantics && !column.reference && !column.system && (column.type === "integer" || column.type === "numeric")
      ? {
          exactNumber: column.type,
          exactOperators: semantics.operatorsByColumnType[column.type]?.filter(
            ({ id }) => id !== "formula_error" || !!column.formula
          ),
        }
      : {}),
    ...(column.operators !== undefined ? { operators: [...column.operators] } : {}),
    ...(column.reference !== undefined
      ? {
          refKind: column.reference.kind,
          refTableId: column.reference.tableId,
          refMany: column.reference.many,
          ...(column.reference.displayColumnId !== undefined
            ? { refDisplayColumn: column.reference.displayColumnId }
            : {}),
          ...(column.reference.colorColumnId !== undefined ? { refColorColumn: column.reference.colorColumnId } : {}),
          ...(column.reference.junctionTableId !== undefined
            ? { refJunctionTable: column.reference.junctionTableId }
            : {}),
        }
      : {}),
    ...(column.system !== undefined ? { system: column.system } : {}),
    ...(column.formula !== undefined
      ? {
          computed: true as const,
          formula: { expr: column.formula.expr, registryVersion: column.formula.registryVersion },
        }
      : {}),
    ...(column.numberDisplay !== undefined
      ? {
          ...(column.numberDisplay.decimals !== undefined ? { decimals: column.numberDisplay.decimals } : {}),
          ...(column.numberDisplay.thousands !== undefined ? { thousands: column.numberDisplay.thousands } : {}),
          ...(column.numberDisplay.prefix !== undefined ? { prefix: column.numberDisplay.prefix } : {}),
          ...(column.numberDisplay.suffix !== undefined ? { suffix: column.numberDisplay.suffix } : {}),
          ...(column.numberDisplay.allowNegative !== undefined
            ? { allowNegative: column.numberDisplay.allowNegative }
            : {}),
        }
      : {}),
  };
  return bridge;
}

/** The wire table description's grid stand (the grid reads the `name`
 *  flat over the wire's `TableDescription`). */
function descriptionToGrid(description: TableDescription, semantics?: QuerySemantics): BridgeTableDescription {
  return {
    name: description.table.name,
    columns: description.columns.map((column) => columnToGrid(column, semantics)),
  };
}

/** The write's context: the fresh client-issued operation id (a UUID,
 *  unique within the retention) + the issue time. Every user action stands
 *  a fresh `operationId` — the id is never reused across logical
 *  operations. The lost response's reconciliation (the write's fate) is
 *  the consumer's stand over the bridge's `getOperationStatus`; the UI's
 *  convergence is the rebaseline (the next snapshot / the envelope). */
function newMutationContext(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

/** The undo entry's forward-attempt context (the ambiguous write's stand):
 *  the first attempt stands a fresh `operationId`; a retryable failure keeps
 *  it — the retry of the same ambiguous write (the create whose response
 *  was lost, the commit's fate unknown) replays under the same id, so the
 *  bridge's idempotent dedup stands one effect, never a duplicate; a
 *  successful attempt settles the context (the next cycle stands a fresh
 *  id — a fresh logical operation). */
function createAttemptContext(): { run: <T>(write: (context: MutationContext) => Promise<T>) => Promise<T> } {
  let pending: MutationContext | undefined;
  return {
    run: async (write) => {
      if (pending === undefined) pending = newMutationContext();
      try {
        const result = await write(pending);
        pending = undefined;
        return result;
      } catch (error) {
        if (terminalCode(error)) pending = undefined;
        throw error;
      }
    },
  };
}

/** The structured error's code (null = the failure carries no machine
 *  code — the transport-level stand). */
function errorCodeOf(error: unknown): BridgeErrorCode | null {
  return isBridgeError(error) ? error.code : null;
}

/** The table-level fatal codes (the contract's `not_found` / `forbidden`
 *  stand): the table is gone for this client (deleted / foreign / the
 *  permission lost) — the operation stops and the sensitive cache (the
 *  rows, the cursor, the revisions) stands cleared, the delivery stops.
 *  The write's `not_found` (the GC'd row / the deleted column residue)
 *  is the row-level stand — it stands NOT fatal (the table stands alive,
 *  the failed op stands retryable). */
function isFatalTableError(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code === "not_found" || code === "forbidden" || code === "protocol_mismatch";
}

/** The row's effective read (the write's pre-operation state source):
 *  the committed page row, else the pending row (the filtered-out row the
 *  page holds no reference to — the no-op guard and the undo entry's
 *  pre-operation stand must not strand over its absent entry). */
function rowOf(
  rowsRef: RefCell<DatabaseTableRow[]>,
  pendingRowRef: RefCell<DatabaseTableRow | null>,
  rowId: string
): DatabaseTableRow | undefined {
  const committed = rowsRef.current.find((row) => row.rowId === rowId);
  if (committed !== undefined) return committed;
  const pending = pendingRowRef.current;
  return pending !== null && pending.rowId === rowId ? pending : undefined;
}

export {
  cellValueEqual,
  createAttemptContext,
  columnToGrid,
  rowOfWire,
  descriptionToGrid,
  errorCodeOf,
  isFatalTableError,
  newMutationContext,
  rowOf,
};
