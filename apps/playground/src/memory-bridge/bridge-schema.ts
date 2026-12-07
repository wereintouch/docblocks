/**
 * The in-memory bridge's column-schema operations (over the core): the
 * create over the anchor (the position's clamp stand), the patch's
 * all-or-nothing update (the full spec's pre-validation + the position's
 * re-insert), the soft delete (the definition's detachment — the cells
 * stay in the rows), and the restore (the schema's re-insert over the
 * detached state). Every op stands the idempotent + the envelope's publish.
 */
import type { Column, ColumnCreateInput, MutationContext, MutationReceipt } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { createEnumCatalog, preValidateEnumCreate } from "./bridge-enum-catalog";
import { noOpReceipt } from "./core";
import type { MemoryBridgeCore } from "./core";
import { assertCas, nextRevision } from "./rows";
import { columnIdAt, reindexColumns, validateColumnSpec } from "./schema";
import { clone, deepEqual } from "./utils";

/** The column's create — synchronous by contract: the whole operation
 *  (the preflight, the enum catalog's dictionary + option rows, the
 *  outer column's insert) stands in one JS turn without an await, so no
 *  concurrent mutation can interleave between the catalog's publish and
 *  the outer validate / anchor check — a rejected outer can never leave
 *  an orphan catalog. The public surface wraps it in a promise. */
function createColumn(
  core: MemoryBridgeCore,
  tableId: string,
  input: ColumnCreateInput,
  ctx: MutationContext
): MutationReceipt<Column> {
  const table = core.tableOf(tableId);
  // Replay uses the request, not the schema or the catalog IDs it created.
  const fingerprint = core.fingerprintOf("createColumn", {
    tableId,
    column: input.column,
    afterColumnId: input.afterColumnId ?? null,
    enumOptions: input.enumOptions ?? null,
  });
  const committed = core.replay<Column>(ctx, fingerprint);
  if (committed !== undefined) return committed;
  const reference = input.column.reference;
  // The options stand the enum column's CREATE (the reference kind "enum"
  // without the tableId — the consumer creates the dictionary). Over an
  // existing catalog they are a misuse (the options' edits write the
  // dictionary's rows).
  if (input.enumOptions !== undefined && !(reference?.kind === "enum" && reference.tableId === undefined)) {
    throw new BridgeError(
      "validation",
      'The enumOptions stand the enum column\'s create (the reference kind "enum" without the tableId).'
    );
  }
  // The enum catalog is the consumer's structure: the create's
  // `enumOptions` stand the initial dictionary (the reference's ids are
  // assigned here, never by the client). The catalog stands as
  // prepare + commit: the plan (the derived ids — the table's over the
  // registry, the option ops' over the batch's own limits, and the
  // collision-free derived operation ids) resolves over the private
  // state ahead of the first side effect, then the whole composite
  // commits in this single synchronous turn: a rejected create stands no
  // orphan hidden dictionary, no envelope, no observer event, no
  // interleaved mutation can strand the catalog over a rejected outer,
  // and no squatting derived operation id can stand a conflict or a
  // foreign receipt over the catalog's inner ops.
  let catalog: ReturnType<typeof createEnumCatalog> | undefined;
  if (input.enumOptions !== undefined && reference?.kind === "enum" && reference.tableId === undefined) {
    preValidateEnumCreate(core, table, input, reference);
    catalog = createEnumCatalog(core, table, input.column.name, input.enumOptions, ctx);
  }
  const referenceTableId = reference?.tableId ?? catalog?.tableId;
  if (reference !== undefined && referenceTableId === undefined) {
    throw new BridgeError("validation", "The reference requires the tableId (or the enum create's enumOptions).");
  }
  const displayColumnId = reference?.displayColumnId ?? catalog?.displayColumnId;
  const colorColumnId = reference?.colorColumnId ?? catalog?.colorColumnId;
  const strictReference: NonNullable<Column["reference"]> | undefined =
    reference === undefined || referenceTableId === undefined
      ? undefined
      : {
          kind: reference.kind,
          tableId: referenceTableId,
          many: reference.many,
          ...(displayColumnId === undefined ? {} : { displayColumnId }),
          ...(colorColumnId === undefined ? {} : { colorColumnId }),
          ...(reference.junctionTableId === undefined ? {} : { junctionTableId: reference.junctionTableId }),
        };
  const columnSpec: Omit<Column, "id" | "revision"> = {
    ...input.column,
    ...(strictReference === undefined ? { reference: undefined } : { reference: strictReference }),
  };
  return core.idempotent(ctx, fingerprint, () => {
    validateColumnSpec(core.tables, table, columnSpec);
    let position: number;
    if (input.afterColumnId !== undefined) {
      const anchor = table.columns.findIndex((column) => column.id === input.afterColumnId);
      if (anchor === -1)
        throw new BridgeError("invalid_column", `The anchor column "${input.afterColumnId}" is unknown.`);
      position = anchor + 1;
    } else {
      position = Math.min(columnSpec.position, table.columns.length);
    }
    const column: Column = {
      id: columnIdAt(table.id, ++table.nextColumnSeq),
      name: columnSpec.name,
      type: columnSpec.type,
      position,
      nullable: columnSpec.nullable,
      revision: nextRevision(table),
      ...(columnSpec.operators !== undefined ? { operators: [...columnSpec.operators] } : {}),
      ...(columnSpec.system !== undefined ? { system: columnSpec.system } : {}),
      ...(columnSpec.reference !== undefined ? { reference: clone(columnSpec.reference) } : {}),
      ...(columnSpec.numberDisplay !== undefined ? { numberDisplay: clone(columnSpec.numberDisplay) } : {}),
    };
    table.columns.splice(position, 0, column);
    reindexColumns(table);
    table.schemaRevision = nextRevision(table);
    const wire = clone(column);
    return core.publish(table, ctx.operationId, wire, { [column.id]: column.revision }, [
      { type: "field.created", payload: { column: wire, schemaRevision: table.schemaRevision } },
    ]);
  });
}

async function updateColumn(
  core: MemoryBridgeCore,
  tableId: string,
  columnId: string,
  patch: Partial<Omit<Column, "id" | "revision">>,
  ctx: MutationContext
): Promise<MutationReceipt<Column>> {
  const table = core.tableOf(tableId);
  const fingerprint = core.fingerprintOf("updateColumn", { tableId, columnId, patch });
  // The column lookup stands the fresh execution only (inside the
  // closure): a replay of the committed patch must stand the stored
  // receipt, not the invalid_column of the already-deleted column.
  return core.idempotent(ctx, fingerprint, () => {
    const column = table.columns.find((entry) => entry.id === columnId);
    if (column === undefined) throw new BridgeError("invalid_column", `The column "${columnId}" is unknown.`);
    // Pre-validate the whole patch before the mutation: the patch merged
    // over the current column stands the complete spec (the create's
    // full validation — the per-key check stood the name / the nullable
    // / the position only and missed the numberDisplay / the operators
    // / the reference's contract), and the invalid spec stands no
    // partial apply (the patch's all-or-nothing stand).
    // The CAS stand: the stale expectedRevision (a concurrent rename /
    // patch) rejects with `conflict` — the client retries over the fresh
    // read instead of silently overwriting.
    assertCas(
      column.revision,
      ctx.expectedRevision,
      (code, message) => {
        throw new BridgeError(code, message);
      },
      `the column "${columnId}"`
    );
    const spec: Record<string, unknown> = { ...column };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || key === "id" || key === "revision") continue;
      spec[key] = value;
    }
    validateColumnSpec(core.tables, table, spec as Omit<Column, "id" | "revision">, columnId);
    let changed = false;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || key === "id" || key === "revision" || deepEqual(column[key as keyof Column], value))
        continue;
      (column as unknown as Record<string, unknown>)[key] = clone(value);
      changed = true;
    }
    if (!changed) return noOpReceipt(ctx, table, clone(column));
    // The position patch stands the move (the reindex rewrites the
    // positions over the array's order — the patch's value stands the
    // re-insert at the target index, not the stored number): the
    // clamped stand (the create's Math.min position over the insert
    // index stands the move's last-index stand).
    const at = table.columns.indexOf(column);
    if (typeof patch.position === "number" && Number.isInteger(patch.position) && patch.position >= 0) {
      const target = Math.min(patch.position, table.columns.length - 1);
      if (target !== at) {
        table.columns.splice(at, 1);
        table.columns.splice(target, 0, column);
      }
    }
    reindexColumns(table);
    table.schemaRevision = nextRevision(table);
    column.revision = nextRevision(table);
    const wire = clone(column);
    return core.publish(table, ctx.operationId, wire, { [columnId]: column.revision }, [
      { type: "field.updated", payload: { column: wire, schemaRevision: table.schemaRevision } },
    ]);
  });
}

async function deleteColumn(
  core: MemoryBridgeCore,
  tableId: string,
  columnId: string,
  ctx: MutationContext
): Promise<MutationReceipt<{ columnId: string }>> {
  const table = core.tableOf(tableId);
  const fingerprint = core.fingerprintOf("deleteColumn", { tableId, columnId });
  // The state check stands the fresh execution only (inside the
  // closure): a replay of the committed delete must stand the stored
  // receipt, not the not_found of the already-gone column.
  return core.idempotent(ctx, fingerprint, () => {
    const at = table.columns.findIndex((column) => column.id === columnId);
    if (at === -1) throw new BridgeError("not_found", `The column "${columnId}" is unknown or already deleted.`);
    const column = table.columns.splice(at, 1)[0]!;
    reindexColumns(table);
    table.detachedColumns.push(column);
    table.schemaRevision = nextRevision(table);
    column.revision = nextRevision(table);
    const before = clone(column);
    return core.publish(table, ctx.operationId, { columnId }, { [columnId]: column.revision }, [
      { type: "field.deleted", payload: { columnId, before, schemaRevision: table.schemaRevision } },
    ]);
  });
}

async function restoreDeletedColumn(
  core: MemoryBridgeCore,
  tableId: string,
  columnId: string,
  ctx: MutationContext
): Promise<MutationReceipt<Column>> {
  const table = core.tableOf(tableId);
  const live = table.columns.find((column) => column.id === columnId);
  if (live !== undefined) {
    const fingerprint = core.fingerprintOf("restoreDeletedColumn", { tableId, columnId });
    return core.idempotent(ctx, fingerprint, () => noOpReceipt(ctx, table, clone(live)));
  }
  const at = table.detachedColumns.findIndex((column) => column.id === columnId);
  if (at === -1) throw new BridgeError("not_found", `No deleted column "${columnId}" to restore.`);
  const fingerprint = core.fingerprintOf("restoreDeletedColumn", { tableId, columnId });
  return core.idempotent(ctx, fingerprint, () => {
    const column = table.detachedColumns.splice(at, 1)[0]!;
    table.columns.splice(Math.min(column.position, table.columns.length), 0, column);
    reindexColumns(table);
    table.schemaRevision = nextRevision(table);
    column.revision = nextRevision(table);
    const wire = clone(column);
    return core.publish(table, ctx.operationId, wire, { [columnId]: column.revision }, [
      { type: "field.restored", payload: { column: wire, schemaRevision: table.schemaRevision } },
    ]);
  });
}

export { createColumn, deleteColumn, restoreDeletedColumn, updateColumn };
