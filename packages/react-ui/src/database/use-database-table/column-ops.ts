/** Schema writes and forward-only history for one bridge table. */
import { BridgeError, isBridgeError, toBridgeError } from "../bridge";
import type { BridgeColumn, Column, ColumnUpdatePatch, EnumOptionInput } from "../bridge";
import { columnInverseOf, columnPatchOf, columnSpecOf, columnUndoPatchOf } from "./column-spec";
import type { ColumnSettingsInverse, ColumnSettingsPatch } from "./column-spec";
import type { ColumnOpsContext, FinishHistoryBoundary, TailCheck } from "./models";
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
      await bridge.updateColumn(tableId, columnId, first.patch, first.context);
    } catch (operationError) {
      if (!cas || !isBridgeError(operationError) || operationError.code !== "conflict") throw operationError;
      // Keep the retry's schema local to this operation: the grid may have switched tables.
      const retry = prepare(await readColumn());
      if (retry !== null) await bridge.updateColumn(tableId, columnId, retry.patch, retry.context);
    }
  };

  const addColumn = async (
    column: BridgeColumn,
    enumOptions?: EnumOptionInput[],
    afterColumnId?: string
  ): Promise<string> => {
    const tail = captureTail();
    const spec = columnSpecOf(column, descriptionRef.current?.columns.length ?? 0);
    // The identity cell stands the column the inverse addresses: the
    // redo re-creates with a FRESH bridge-assigned id (a fresh logical
    // operation).
    let liveColumnId: string;
    try {
      const receipt = await bridge.createColumn(
        tableId,
        {
          column: spec,
          ...(enumOptions !== undefined ? { enumOptions } : {}),
          ...(afterColumnId !== undefined ? { afterColumnId } : {}),
        },
        newMutationContext()
      );
      liveColumnId = receipt.result.id;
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
    // The redo's attempt context: the retry of an ambiguous create (the
    // lost response) replays under the same operation id; a settled
    // attempt stands a fresh id (a fresh logical operation).
    const attempts = createAttemptContext();
    // Without the `columnRestore` capability the consumer's
    // `deleteColumn` destroys the column's data — the removal is NOT
    // undoable and never enters the stack. A system role's show / hide
    // pair stands no column restore: the add-column menu re-shows the
    // role, so the create enters no undo entry.
    if (tail() && column.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
      pushUndo(
        {
          label: `create column ${liveColumnId}`,
          forward: async () => {
            const redoReceipt = await attempts.run((context) =>
              bridge.createColumn(
                tableId,
                { column: spec, ...(afterColumnId !== undefined ? { afterColumnId } : {}) },
                context
              )
            );
            liveColumnId = redoReceipt.result.id;
          },
          inverse: async () => {
            await bridge.deleteColumn(tableId, liveColumnId, newMutationContext());
          },
        },
        bridge,
        tableId
      );
    }
    // The bridge-assigned id stands the caller's view-state stand (the
    // block's `columnOrder` attr appends the real id, never the draft's
    // placeholder).
    return liveColumnId;
  };

  const updateColumn = async (columnId: string, patch: ColumnSettingsPatch): Promise<void> => {
    const tail = captureTail();
    if (columnOf(columnId) === undefined) return;
    const settings = { ...patch, ...(patch.operators !== undefined ? { operators: [...patch.operators] } : {}) };
    const apply = async (isRedo: boolean): Promise<ColumnSettingsInverse | null | undefined> => {
      let previous: ColumnSettingsInverse | null | undefined;
      let finishBoundary: FinishHistoryBoundary | undefined;
      let committed = false;
      try {
        await updateColumnWithCas(
          columnId,
          (column) => {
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
          isRedo || !capabilitiesRef.current.includes("cas")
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
      let inverse = previous;
      pushUndo(
        {
          label: `update column ${columnId}`,
          forward: async () => {
            inverse = (await apply(true)) ?? inverse;
          },
          inverse: () => updateColumnWithCas(columnId, (column) => columnUndoPatchOf(column, inverse), true),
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
      await bridge.deleteColumn(tableId, columnId, newMutationContext());
      // Without the `columnRestore` capability the removal is NOT
      // undoable (the same stand as the row removal without the
      // `rowRestore`). A system role's delete stands the consumer's hide:
      // nothing is restored, the add-column menu re-shows the role.
      if (tail() && target.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
        pushUndo(
          {
            label: `delete column ${columnId}`,
            forward: async () => {
              await bridge.deleteColumn(tableId, columnId, newMutationContext());
            },
            inverse: async () => {
              await bridge.restoreDeletedColumn(tableId, columnId, newMutationContext());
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
    const current = columnOf(columnId);
    if (current === undefined || current.name === name) return;
    try {
      await updateColumnWithCas(columnId, (column) => {
        if (approval?.signal.aborted) return null;
        if (approval && (column.reference?.kind !== "enum" || column.reference.tableId !== approval.tableId)) {
          throw new BridgeError("conflict", "The column no longer uses this catalog.");
        }
        return { name };
      });
      if (tail() && !approval?.signal.aborted)
        pushUndo(
          {
            label: `rename column ${columnId}`,
            forward: () => updateColumnWithCas(columnId, () => ({ name })),
            inverse: () => updateColumnWithCas(columnId, () => ({ name: current.name })),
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
      await bridge.renameTable(tableId, { name }, newMutationContext());
      const forwardAttempt = createAttemptContext();
      const inverseAttempt = createAttemptContext();
      if (tail())
        pushUndo(
          {
            label: `rename table to ${name}`,
            forward: async () => {
              await forwardAttempt.run((context) => bridge.renameTable(tableId, { name }, context));
            },
            inverse: async () => {
              await inverseAttempt.run((context) => bridge.renameTable(tableId, { name: previous }, context));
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
