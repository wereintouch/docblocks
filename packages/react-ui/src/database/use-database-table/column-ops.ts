/** Schema writes and forward-only history for one bridge table. */
import { BridgeError, getDatabaseExtension, isBridgeError, toBridgeError } from "../bridge";
import type { BridgeColumn, Column, ColumnUpdatePatch, EnumOptionInput } from "../bridge";
import { columnCreationHistory } from "./column-create-history";
import { columnInverseOf, columnPatchOf, columnSpecOf, columnUndoPatchOf } from "./column-spec";
import type { ColumnSettingsInverse } from "./column-spec";
import type { ColumnOpsContext, ColumnSettingsPatch, FinishHistoryBoundary, TailCheck } from "./models";
import { createAttemptContext, newMutationContext } from "./utils";

interface CatalogApproval {
  signal: AbortSignal;
  tableId: string;
}

interface ColumnOps {
  addColumn: (column: BridgeColumn, enumOptions?: EnumOptionInput[], afterColumnId?: string) => Promise<string>;
  updateColumn: (columnId: string, patch: ColumnSettingsPatch) => Promise<void>;
  deleteColumn: (columnId: string) => Promise<void>;
  renameColumn: (columnId: string, name: string, approval?: CatalogApproval) => Promise<void>;
  renameTable: (name: string) => Promise<void>;
}

function createColumnOps(ctx: ColumnOpsContext): ColumnOps {
  const { bridge, tableId, descriptionRef, capabilitiesRef } = ctx;
  const { pushUndo, captureTail } = ctx;
  // A superseded or broken session cannot publish errors to the active grid.
  const noteError = (tail: TailCheck, operationError: unknown) => {
    if (tail()) ctx.noteError(operationError);
  };

  const columnOf = (columnId: string): Column | undefined =>
    descriptionRef.current?.columns.find((column) => column.id === columnId);

  /** Build each attempt's nested patch and CAS context from the same column snapshot. */
  const updateColumnWithCas = async (
    columnId: string,
    patchOf: (column: Column) => ColumnUpdatePatch | null,
    readFresh = false
  ): Promise<void> => {
    const cas = capabilitiesRef.current.includes("cas");
    const prepare = (column: Column | undefined) => {
      if (column === undefined) throw new BridgeError("invalid_column", `The column "${columnId}" is unknown.`);
      const patch = patchOf(column);
      if (patch === null) return null;
      if (patch.clear !== undefined && !capabilitiesRef.current.includes("columnSettingsReset")) {
        throw new BridgeError("conflict", "The bridge does not support clearing column settings.");
      }
      return { patch, context: { ...newMutationContext(), ...(cas ? { expectedRevision: column.revision } : {}) } };
    };
    const readColumn = async () =>
      (await bridge.describeTable(tableId)).columns.find((column) => column.id === columnId);
    const first = prepare(readFresh ? await readColumn() : columnOf(columnId));
    if (first === null) return;
    try {
      await ctx.writes.updateColumn(tableId, columnId, first.patch, first.context);
    } catch (operationError) {
      if (!cas || !isBridgeError(operationError) || operationError.code !== "conflict") throw operationError;
      // Keep the retry's schema local to this operation: the grid may have switched tables.
      const retry = prepare(await readColumn());
      if (retry !== null) await ctx.writes.updateColumn(tableId, columnId, retry.patch, retry.context);
    }
  };

  const addColumn = async (
    column: BridgeColumn,
    enumOptions?: EnumOptionInput[],
    afterColumnId?: string
  ): Promise<string> => {
    const tail = captureTail();
    const spec = columnSpecOf(column, descriptionRef.current?.columns.length ?? 0);
    let columnId: string;
    try {
      const receipt = await ctx.writes.createColumn(
        tableId,
        {
          column: spec,
          ...(enumOptions !== undefined ? { enumOptions } : {}),
          ...(afterColumnId !== undefined ? { afterColumnId } : {}),
        },
        newMutationContext()
      );
      columnId = receipt.result.id;
      // The consumer's catalog ids stand the spec (the redo re-creates the
      // column over the same dictionary / junction; the catalog's options
      // stand the first create's).
      if (receipt.result.reference !== undefined) {
        spec.reference = { ...receipt.result.reference };
      }
    } catch (operationError) {
      noteError(tail, operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
    // Only soft-deletable data columns enter history; the menu re-shows system roles.
    if (tail() && column.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
      const redoInput = { column: spec, ...(afterColumnId !== undefined ? { afterColumnId } : {}) };
      pushUndo(columnCreationHistory(ctx, columnId, redoInput), bridge, tableId);
    }
    return columnId;
  };

  const updateColumn = async (columnId: string, patch: ColumnSettingsPatch): Promise<void> => {
    const tail = captureTail();
    if (columnOf(columnId) === undefined) return;
    const settings = {
      ...patch,
      ...(patch.operators !== undefined ? { operators: [...patch.operators] } : {}),
      ...(patch.rating !== undefined ? { rating: { ...patch.rating } } : {}),
    };
    const apply = async (isRedo: boolean): Promise<ColumnSettingsInverse | null | undefined> => {
      let previous: ColumnSettingsInverse | null | undefined;
      let finishBoundary: FinishHistoryBoundary | undefined;
      let committed = false;
      try {
        await updateColumnWithCas(
          columnId,
          (column) => {
            previous = undefined;
            const wirePatch = columnPatchOf(column, settings);
            if (wirePatch === null) return null;
            const canReset = capabilitiesRef.current.includes("columnSettingsReset");
            previous = columnInverseOf(column, settings, wirePatch, canReset);
            if (previous === null) {
              if (isRedo) throw new BridgeError("conflict", "Redo cannot restore a setting that is now absent.");
              // The bridge may commit before its receipt arrives, including on a CAS retry.
              if (tail()) finishBoundary ??= ctx.beginHistoryBoundary();
            }
            return wirePatch;
          },
          // A stale snapshot cannot detect a rating no-op: no write would reach CAS.
          isRedo || settings.rating !== undefined || !capabilitiesRef.current.includes("cas")
        );
        committed = previous === null && tail();
        return previous;
      } finally {
        finishBoundary?.(committed);
      }
    };
    try {
      const previous = await apply(false);
      if (!tail() || previous === null || previous === undefined) return;
      let inverse: ColumnSettingsInverse | undefined = previous;
      pushUndo(
        {
          label: `update column ${columnId}`,
          forward: async () => {
            inverse = (await apply(true)) ?? undefined;
          },
          inverse: async () => {
            const previous = inverse;
            if (previous !== undefined) {
              await updateColumnWithCas(columnId, (column) => columnUndoPatchOf(column, previous), true);
            }
          },
        },
        bridge,
        tableId
      );
    } catch (operationError) {
      noteError(tail, operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const deleteColumn = async (columnId: string): Promise<void> => {
    const tail = captureTail();
    const target = descriptionRef.current?.columns.find((entry) => entry.id === columnId);
    if (target === undefined) return;
    try {
      await ctx.writes.deleteColumn(tableId, columnId, newMutationContext());
      // Without the `columnRestore` capability the removal is NOT
      // undoable (the same stand as the row removal without the
      // `rowRestore`). A system role's delete stands the consumer's hide:
      // nothing is restored, the add-column menu re-shows the role.
      if (tail() && target.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
        pushUndo(
          {
            label: `delete column ${columnId}`,
            forward: async () => {
              await ctx.writes.deleteColumn(tableId, columnId, newMutationContext());
            },
            inverse: async () => {
              await ctx.writes.restoreDeletedColumn(tableId, columnId, newMutationContext());
            },
          },
          bridge,
          tableId
        );
      }
    } catch (operationError) {
      noteError(tail, operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const renameColumn: ColumnOps["renameColumn"] = async (columnId, name, approval) => {
    const tail = captureTail();
    const description = descriptionRef.current;
    const current = description?.columns.find((column) => column.id === columnId);
    if (!description || !current || current.name === name) return;
    try {
      if (current.formula !== undefined) {
        if (approval?.signal.aborted) return;
        if (approval) throw new BridgeError("conflict", "The column no longer uses this catalog.");
        const formulas = getDatabaseExtension(bridge.extensions, new Set(capabilitiesRef.current), "formulas");
        if (!ctx.reversible || !formulas) {
          throw new BridgeError("forbidden", "Renaming a formula requires reversible edits.");
        }
        const { expr, registryVersion } = current.formula;
        const input = { columnId, name, expr, registryVersion, expectedSchemaRevision: description.schemaRevision };
        await ctx.reversible(`rename column ${columnId}`, (context) => formulas.saveFormula(tableId, input, context));
        return;
      }
      let previousName = current.name;
      const applyRename = (isRedo = false) =>
        updateColumnWithCas(columnId, (column) => {
          if (!isRedo && approval?.signal.aborted) return null;
          if (
            !isRedo &&
            approval &&
            (column.reference?.kind !== "enum" || column.reference.tableId !== approval.tableId)
          ) {
            throw new BridgeError("conflict", "The column no longer uses this catalog.");
          }
          previousName = column.name;
          return { name };
        });
      await applyRename();
      if (tail() && !approval?.signal.aborted)
        pushUndo(
          {
            label: `rename column ${columnId}`,
            forward: () => applyRename(true),
            inverse: () => updateColumnWithCas(columnId, () => ({ name: previousName })),
          },
          bridge,
          tableId
        );
    } catch (operationError) {
      noteError(tail, operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const renameTable = async (name: string): Promise<void> => {
    const tail = captureTail();
    const previous = descriptionRef.current?.table.name;
    if (previous === undefined || previous === name) return;
    try {
      await ctx.writes.renameTable(tableId, { name }, newMutationContext());
      const forwardAttempt = createAttemptContext();
      const inverseAttempt = createAttemptContext();
      if (tail())
        pushUndo(
          {
            label: `rename table to ${name}`,
            forward: async () => {
              await forwardAttempt.run((context) => ctx.writes.renameTable(tableId, { name }, context));
            },
            inverse: async () => {
              await inverseAttempt.run((context) => ctx.writes.renameTable(tableId, { name: previous }, context));
            },
          },
          bridge,
          tableId
        );
    } catch (operationError) {
      noteError(tail, operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  return { addColumn, updateColumn, deleteColumn, renameColumn, renameTable };
}

export { createColumnOps };
export type { CatalogApproval, ColumnOps };
