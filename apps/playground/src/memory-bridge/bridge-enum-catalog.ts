/**
 * The in-memory bridge's enum catalog create (the consumer's structure):
 * the hidden dictionary over the `name` / `color` columns + the option
 * rows — the atomic stand of the column create's `enumOptions`. The
 * catalog stands as prepare + commit: the plan (the derived table /
 * column ids, the option ops over them, the batch's own limits, and the
 * collision-free derived operation ids) resolves over the private state
 * ahead of the first side effect; the commit then runs the whole
 * composite in the same synchronous turn — a rejection stands no
 * dictionary, no envelope, no idempotency entry, and no foreign receipt
 * can interleave through a squatting derived operation id.
 */
import type { ColumnCreateInput, EnumOptionInput, MutationContext } from "docblocks-react-ui";
import { BridgeError, ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN } from "docblocks-react-ui";

import { batchRows, validateBatchLimits } from "./bridge-rows";
import { createColumn } from "./bridge-schema";
import { allocateTableId, createTable } from "./bridge-tables";
import type { MemoryBridgeCore } from "./core";
import type { MemoryTable } from "./models";
import { columnIdAt, validateColumnSpec } from "./schema";

/** The created catalog's ids (the reference's fields). */
interface EnumCatalogIds {
  tableId: string;
  displayColumnId: string;
  colorColumnId: string;
}

/** An option row op (the `batchRows`'s create stand over the dictionary). */
type EnumOptionRowOp = { op: "create"; row: Record<string, unknown>; beforeRowId: null };

/** The catalog's staged plan (the private preparation's stand): the
 *  derived ids, the option ops over them, and the collision-free derived
 *  operation ids — every failure the commit could stand resolves here,
 *  before the first side effect. */
interface EnumCatalogPlan extends EnumCatalogIds {
  ops: EnumOptionRowOp[];
  operationIds: { table: string; name: string; color: string; options: string };
}

/** The derived operation id's allocation: the canonical derived id while
 *  it stands free, else an iteration suffix — collision-free against
 *  every recorded operation, so a squatting operation id (an unrelated
 *  column created over `${outer}:enum-catalog:name`, say) never stands
 *  an idempotency conflict mid-commit nor a foreign receipt's replay. */
function allocateOperationId(core: MemoryBridgeCore, ctx: MutationContext, suffix: string): string {
  let id = `${ctx.operationId}:enum-catalog:${suffix}`;
  let attempt = 1;
  while (core.idempotency.has(id)) id = `${ctx.operationId}:enum-catalog:${suffix}:${attempt++}`;
  return id;
}

/** The catalog's plan — pure over the shared state (no side effect): the
 *  table id over the same allocation the commit's `createTable` stands
 *  (the same synchronous turn over the same registry — the committed
 *  dictionary bears the planned id), the dictionary's own column ids
 *  (`createColumn`'s `c-<tableId>-<seq>` allocation over the fresh
 *  table), the option ops over them, the batch's own limits (the same
 *  gates `batchRows` would stand over these exact ops), and the derived
 *  operation ids. A rejected plan stands nothing at all. */
function prepareEnumCatalog(
  core: MemoryBridgeCore,
  table: MemoryTable,
  columnName: string,
  options: EnumOptionInput[],
  ctx: MutationContext
): EnumCatalogPlan {
  const tableId = allocateTableId(core, `${table.name} ${columnName} enum`);
  const displayColumnId = columnIdAt(tableId, 1);
  const colorColumnId = columnIdAt(tableId, 2);
  const operationIds = {
    table: allocateOperationId(core, ctx, "table"),
    name: allocateOperationId(core, ctx, "name"),
    color: allocateOperationId(core, ctx, "color"),
    options: allocateOperationId(core, ctx, "options"),
  };
  // The options stood pre-validated (the preflight's shape check): every
  // name is a non-empty string — no silent drop branch here.
  const ops: EnumOptionRowOp[] = options.map((option) => {
    const cells: Record<string, unknown> = { [displayColumnId]: option.name.trim() };
    if (typeof option.color === "string" && option.color !== "") cells[colorColumnId] = option.color;
    return { op: "create" as const, row: cells, beforeRowId: null };
  });
  // Validate the actual serialized batch, including generated column IDs,
  // before creating any table. Its byte size also bounds every option row.
  validateBatchLimits(ops);
  return { tableId, displayColumnId, colorColumnId, ops, operationIds };
}

/** The enum catalog's commit over a prepared plan: the hidden dictionary
 *  (the `name` / `color` columns) + the option rows. Every step stands
 *  pre-validated by the plan and can no longer fail once the first
 *  publish landed: the derived ids stand collision-free against the
 *  idempotency store (no replay, no conflict), the column specs are the
 *  fixed valid pair, and the option ops passed the batch's own gates in
 *  the plan — the whole composite commits in this one synchronous turn.
 *  The inner ops stand their own idempotency entries under the planned
 *  derived ids (a retry of the outer op replays the catalog's stored
 *  receipts — no duplicate dictionary, no foreign receipt mix-up). */
function createEnumCatalog(
  core: MemoryBridgeCore,
  table: MemoryTable,
  columnName: string,
  options: EnumOptionInput[],
  ctx: MutationContext
): EnumCatalogIds {
  const plan = prepareEnumCatalog(core, table, columnName, options, ctx);
  const inner = (operationId: string): MutationContext => ({ operationId, issuedAt: ctx.issuedAt });
  createTable(core, { name: `${table.name} ${columnName} enum`, system: true }, inner(plan.operationIds.table));
  createColumn(
    core,
    plan.tableId,
    { column: { name: ENUM_OPTION_NAME_COLUMN, type: "text", position: 0, nullable: true } },
    inner(plan.operationIds.name)
  );
  createColumn(
    core,
    plan.tableId,
    { column: { name: ENUM_OPTION_COLOR_COLUMN, type: "text", position: 1, nullable: true } },
    inner(plan.operationIds.color)
  );
  if (plan.ops.length > 0) batchRows(core, plan.tableId, { ops: plan.ops }, inner(plan.operationIds.options));
  return {
    tableId: plan.tableId,
    displayColumnId: plan.displayColumnId,
    colorColumnId: plan.colorColumnId,
  };
}

/** The enum create's pre-validation — the create's whole stand ahead of
 *  its first side effect (the catalog): the column's own shape, the
 *  anchor's existence, the reference's own fields (the junction's
 *  table, the declared display / color ids — none of them can stand in
 *  the fresh dictionary the create owns), and the options' own shape.
 *  A rejected create stands no hidden table, no envelope, no observer
 *  event. */
function preValidateEnumCreate(
  core: MemoryBridgeCore,
  table: MemoryTable,
  input: ColumnCreateInput,
  reference: NonNullable<ColumnCreateInput["column"]["reference"]>
): void {
  validateColumnSpec(core.tables, table, { ...input.column, reference: undefined });
  if (input.afterColumnId !== undefined && !table.columns.some((column) => column.id === input.afterColumnId)) {
    throw new BridgeError("invalid_column", `The anchor column "${input.afterColumnId}" is unknown.`);
  }
  if (typeof reference.many !== "boolean") {
    throw new BridgeError("validation", "The column reference cardinality must be a boolean.");
  }
  if (reference.junctionTableId !== undefined && !core.tables.has(reference.junctionTableId)) {
    throw new BridgeError("not_found", `The reference junction table "${reference.junctionTableId}" is unknown.`);
  }
  // The create's `enumOptions` stand the dictionary's own ids: a
  // client-declared display / color id can never stand in the fresh
  // dictionary — the create rejects before any catalog commits.
  if (reference.displayColumnId !== undefined || reference.colorColumnId !== undefined) {
    throw new BridgeError(
      "invalid_column",
      "The enum create's enumOptions assign the display / color columns (the declared ids cannot stand in the fresh dictionary)."
    );
  }
  // The options' own shape stands validated over the preflight too: a
  // malformed entry (a non-array, a non-object, a blank / non-string
  // name, a non-string color) rejects before the first side effect —
  // the catalog never stands over options the create would only
  // discover as invalid halfway through.
  const options = input.enumOptions;
  if (!Array.isArray(options)) {
    throw new BridgeError("validation", "The enum create's enumOptions must be an array of options.");
  }
  options.forEach((option, index) => {
    if (option === null || typeof option !== "object" || Array.isArray(option)) {
      throw new BridgeError("validation", `The enum option ops[${index}] must be an object.`, {
        path: `enumOptions[${index}]`,
      });
    }
    if (typeof option.name !== "string" || option.name.trim() === "") {
      throw new BridgeError("validation", `The enum option ops[${index}].name must be a non-empty string.`, {
        path: `enumOptions[${index}].name`,
      });
    }
    if (option.color !== undefined && typeof option.color !== "string") {
      throw new BridgeError("validation", `The enum option ops[${index}].color must be a string.`, {
        path: `enumOptions[${index}].color`,
      });
    }
  });
}

export { createEnumCatalog, prepareEnumCatalog, preValidateEnumCreate };
export type { EnumCatalogIds, EnumCatalogPlan };
