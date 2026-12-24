import { BridgeError } from "docblocks-react-ui";
import type { BatchOp, Column, DomainEvent, MutationReceipt, RowWire, TableEvent } from "docblocks-react-ui";

import type { MemoryBridgeCore } from "./core";
import { exactNumberText } from "./exact-number";
import { exactType } from "./exact-query";
import type { MemoryTable } from "./models";

interface ProjectionSchema {
  tableId: string;
  computed: boolean;
  numbers: Map<string, "integer" | "numeric">;
}

// A revision's types must outlive conversions and receipt expiry. The ledger
// retains only the wire-relevant metadata, never a second copy of the rows.
const schemas = new WeakMap<MemoryTable, { revision: string; columns: Column[]; schema: ProjectionSchema }>();

function projectionSchema(table: MemoryTable, events: DomainEvent[] = []): ProjectionSchema {
  let current = schemas.get(table);
  if (current?.revision !== table.schemaRevision || current.columns !== table.columns) {
    const numbers: ProjectionSchema["numbers"] = new Map();
    for (const column of [...table.columns, ...table.detachedColumns]) {
      const type = exactType(column);
      if (type) numbers.set(column.id, type);
    }
    const computed = table.columns.some((column) => column.formula !== undefined);
    current = {
      revision: table.schemaRevision,
      columns: table.columns,
      schema: { tableId: table.id, computed, numbers },
    };
    schemas.set(table, current);
  }
  // The deletion preimage may carry the last formula in the table.
  if (events.some((event) => event.type === "field.deleted" && event.payload.before.formula))
    return { ...current.schema, computed: true };
  return current.schema;
}

function mismatch(): never {
  throw new BridgeError("protocol_mismatch", "The result requires a compatible database projection.");
}

function requireCompatible(table: MemoryTable, exact: boolean, ops?: BatchOp[]): void {
  if (exact || !projectionSchema(table).computed) return;
  for (const op of ops ?? []) {
    const cells = op.op === "create" ? op.row : op.op === "update" ? op.cells : undefined;
    if (cells && table.columns.some((column) => column.formula && Object.hasOwn(cells, column.id))) {
      throw new BridgeError("validation", "Computed columns are read-only.", {
        details: { reason: "computed_column_read_only" },
      });
    }
  }
  mismatch();
}

function committedSchema(core: MemoryBridgeCore, operationId: string | null, exact: boolean): ProjectionSchema {
  const schema = operationId && core.idempotency.get(operationId)?.schema;
  if (!schema || (!exact && schema.computed)) mismatch();
  requireCompatible(core.tableOf(schema.tableId), exact);
  return schema;
}

/** Only typed cells cross codecs; structural numbers and text stay untouched. */
function projectRow(schema: ProjectionSchema, row: RowWire, exact: boolean): RowWire {
  if (!exact && schema.computed) mismatch();
  const cells = { ...row.cells };
  for (const [id, type] of schema.numbers) {
    const value = cells[id];
    if (value == null) continue;
    if (exact) cells[id] = exactNumberText(type, value);
    else {
      const number = Number(value);
      if (!Number.isFinite(number)) mismatch();
      cells[id] = number;
    }
  }
  return { ...row, cells };
}

function projectReceipt<T>(core: MemoryBridgeCore, receipt: MutationReceipt<T>, exact: boolean): MutationReceipt<T> {
  const schema = committedSchema(core, receipt.operationId, exact);
  const { result } = receipt;
  if (result && typeof result === "object" && "rows" in result && Array.isArray(result.rows)) {
    const rows = result.rows.map((row: RowWire) => projectRow(schema, row, exact));
    return { ...receipt, result: { ...result, rows } };
  }
  return receipt;
}

function projectEvent(core: MemoryBridgeCore, frame: TableEvent, exact: boolean): TableEvent {
  const schema = committedSchema(core, frame.operationId, exact);
  if (frame.kind === "invalidate")
    return { ...frame, receipt: frame.receipt && projectReceipt(core, frame.receipt, exact) };
  const events = frame.events.map((event): DomainEvent => {
    switch (event.type) {
      case "row.updated":
      case "row.moved":
      case "row.created":
      case "row.restored":
        return { ...event, payload: { row: projectRow(schema, event.payload.row, exact) } };
      case "row.deleted":
        return { ...event, payload: { ...event.payload, before: projectRow(schema, event.payload.before, exact) } };
      default:
        return event;
    }
  });
  return { ...frame, events, receipt: projectReceipt(core, frame.receipt, exact) };
}

function requireRestorable(table: MemoryTable, columnId: Column["id"], exact: boolean): void {
  requireCompatible(table, exact);
  if (!exact && table.detachedColumns.some((column) => column.id === columnId && column.formula)) mismatch();
}

export { projectEvent, projectReceipt, projectRow, projectionSchema, requireCompatible, requireRestorable };
export type { ProjectionSchema };
