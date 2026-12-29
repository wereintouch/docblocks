/**
 * The in-memory bridge's column-schema operations (over the core): the
 * create over the anchor (the position's clamp stand), the patch's
 * all-or-nothing update (the full spec's pre-validation + the position's
 * re-insert), the soft delete (the definition's detachment — the cells
 * stay in the rows), and the restore (the schema's re-insert over the
 * detached state). Every op stands the idempotent + the envelope's publish.
 */
import type {
  Column,
  ColumnCreateInput,
  ColumnResetKey,
  ColumnUpdatePatch,
  MutationContext,
  MutationReceipt,
} from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { createEnumCatalog, preValidateEnumCreate } from "./bridge-enum-catalog";
import { reissueColumnRevision } from "./column-lineage";
import { noOpReceipt } from "./core";
import type { MemoryBridgeCore } from "./core";
import { assertFormulaColumnRestorable, assertFormulaFieldUnreferenced } from "./formula-fields";
import type { MemoryTable } from "./models";
import { assertCas, nextRevision } from "./rows";
import { columnIdAt, reindexColumns, validateColumnSpec } from "./schema";
import { validateSpecialColumnTransition } from "./special-columns";
import { clone, deepEqual } from "./utils";

function resolveColumnSpec(
  core: MemoryBridgeCore,
  table: MemoryTable,
  input: ColumnCreateInput,
  ctx: MutationContext
): Omit<Column, "id" | "revision"> {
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
  // Validate the outer column and anchor before creating the hidden dictionary.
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
  return {
    ...input.column,
    ...(strictReference === undefined ? { reference: undefined } : { reference: strictReference }),
  };
}

/** The catalog and its referencing column commit before any live delivery. */
function createColumn(
  core: MemoryBridgeCore,
  tableId: string,
  input: ColumnCreateInput,
  ctx: MutationContext
): MutationReceipt<Column> {
  const table = core.tableOf(tableId);
  // The formula's stand belongs to the saveFormula (the create's input's
  // `formula` is a misuse — the type level stands the `never` already).
  if ((input.column as { formula?: unknown }).formula !== undefined) {
    throw new BridgeError("validation", "The create's input takes no formula (the saveFormula's stand owns it).");
  }
  // Replay uses the request, not the schema or the catalog IDs it created.
  const fingerprint = core.fingerprintOf("createColumn", {
    tableId,
    column: input.column,
    afterColumnId: input.afterColumnId ?? null,
    enumOptions: input.enumOptions ?? null,
  });
  return core.idempotent(ctx, fingerprint, (stageCommit) => {
    const columnSpec = resolveColumnSpec(core, table, input, ctx);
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
      ...(columnSpec.rating !== undefined ? { rating: clone(columnSpec.rating) } : {}),
    };
    table.columns.splice(position, 0, column);
    reindexColumns(table);
    table.schemaRevision = nextRevision(table);
    const wire = clone(column);
    return stageCommit(table, wire, { [column.id]: column.revision }, [
      { type: "field.created", payload: { column: wire, schemaRevision: table.schemaRevision } },
    ]);
  });
}

async function updateColumn(
  core: MemoryBridgeCore,
  tableId: string,
  columnId: string,
  patch: ColumnUpdatePatch,
  ctx: MutationContext
): Promise<MutationReceipt<Column>> {
  const table = core.tableOf(tableId);
  const fingerprint = core.fingerprintOf("updateColumn", { tableId, columnId, patch });
  // Idempotent replay still works after the live column has been deleted.
  return core.idempotent(ctx, fingerprint, (stageCommit) => {
    const column = table.columns.find((entry) => entry.id === columnId);
    if (column === undefined) throw new BridgeError("invalid_column", `The column "${columnId}" is unknown.`);
    assertCas(
      column.revision,
      ctx.expectedRevision,
      (code, message) => {
        throw new BridgeError(code, message);
      },
      `the column "${columnId}"`
    );
    const { clear: requested = [], ...changes } = patch;
    if (!Array.isArray(requested)) throw new BridgeError("validation", "Column clear must be a list of settings.");
    const clear: ColumnResetKey[] = [];
    const entries = Object.entries(changes).filter(
      ([key, value]) => value !== undefined && key !== "id" && key !== "revision"
    );
    const spec = { ...column, ...Object.fromEntries(entries) };
    if (entries.some(([key]) => key === "formula")) {
      throw new BridgeError("validation", "The update's input takes no formula (the saveFormula's stand owns it).");
    }
    // The computed column's type / reference / the system's role stand the
    // saveFormula's stand (the expression's inference owns the type).
    if (column.formula !== undefined) {
      for (const [key] of entries) {
        if (key === "type" || key === "reference" || key === "system") {
          throw new BridgeError(
            "validation",
            `The computed column "${column.name}" takes no ${key}'s change (the saveFormula's stand owns it).`
          );
        }
      }
    }
    for (const key of requested as readonly unknown[]) {
      if (key !== "operators" && key !== "reference" && key !== "numberDisplay" && key !== "rating") {
        throw new BridgeError("validation", "Column clear contains an unsupported setting.");
      }
      if (changes[key] !== undefined) throw new BridgeError("validation", `Column patch both sets and clears ${key}.`);
      if (Object.hasOwn(column, key)) clear.push(key);
      delete spec[key];
    }
    // Validate the final shape and prepare copies before touching the live column.
    validateColumnSpec(core.tables, table, spec, columnId);
    validateSpecialColumnTransition(table, column, spec);
    if (spec.type !== column.type || spec.system !== column.system || !deepEqual(spec.reference, column.reference)) {
      assertFormulaFieldUnreferenced(table, columnId);
    }
    const replacements = entries
      .filter(([key, value]) => !deepEqual(column[key as keyof Column], value))
      .map(([key, value]) => [key, clone(value)] as const);
    if (clear.length === 0 && replacements.length === 0) return noOpReceipt(ctx, table, clone(column));
    for (const key of clear) delete column[key];
    for (const [key, value] of replacements) (column as unknown as Record<string, unknown>)[key] = value;
    // Reinsert at the clamped position before mirroring array order into the schema.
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
    return stageCommit(table, wire, { [columnId]: column.revision }, [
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
  return core.idempotent(ctx, fingerprint, (stageCommit) => {
    const at = table.columns.findIndex((column) => column.id === columnId);
    if (at === -1) throw new BridgeError("not_found", `The column "${columnId}" is unknown or already deleted.`);
    assertFormulaFieldUnreferenced(table, columnId);
    const column = table.columns.splice(at, 1)[0]!;
    reindexColumns(table);
    table.detachedColumns.push(column);
    table.schemaRevision = nextRevision(table);
    reissueColumnRevision(table, column, nextRevision(table));
    const before = clone(column);
    return stageCommit(table, { columnId }, { [columnId]: column.revision }, [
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
  const fingerprint = core.fingerprintOf("restoreDeletedColumn", { tableId, columnId });
  return core.idempotent(ctx, fingerprint, (stageCommit) => {
    const live = table.columns.find((column) => column.id === columnId);
    if (live !== undefined) return noOpReceipt(ctx, table, live);
    const at = table.detachedColumns.findIndex((column) => column.id === columnId);
    if (at === -1) throw new BridgeError("not_found", `No deleted column "${columnId}" to restore.`);
    const column = table.detachedColumns[at]!;
    assertFormulaColumnRestorable(table, column);
    table.detachedColumns.splice(at, 1);
    table.columns.splice(Math.min(column.position, table.columns.length), 0, column);
    reindexColumns(table);
    table.schemaRevision = nextRevision(table);
    reissueColumnRevision(table, column, nextRevision(table));
    const wire = clone(column);
    return stageCommit(table, wire, { [columnId]: column.revision }, [
      { type: "field.restored", payload: { column: wire, schemaRevision: table.schemaRevision } },
    ]);
  });
}

export { createColumn, deleteColumn, restoreDeletedColumn, updateColumn };
