/**
 * The column / table schema writes over the bridge: the fresh
 * `operationId`'s write, the bridge-assigned id stand (the create's
 * receipt is the view state the caller appends, never the draft's
 * placeholder), and the forward-only undo entry — gated by the negotiated
 * capabilities (without `columnRestore` the `deleteColumn` destroys the
 * column's data: the removal is NOT undoable and never enters the stack).
 */
import { isBridgeError, toBridgeError } from "../bridge";
import type { BridgeColumn, Column, EnumOptionInput, MutationContext } from "../bridge";
import { columnPatchOf, columnSpecOf } from "./column-spec";
import type { ColumnOpsContext } from "./models";
import { newMutationContext } from "./utils";

interface ColumnOps {
  addColumn: (column: BridgeColumn, enumOptions?: EnumOptionInput[], afterColumnId?: string) => Promise<string>;
  updateColumn: (columnId: string, patch: Partial<Omit<BridgeColumn, "id" | "name">>) => Promise<void>;
  deleteColumn: (columnId: string) => Promise<void>;
  renameColumn: (columnId: string, name: string) => Promise<void>;
  renameTable: (name: string) => Promise<void>;
}

function createColumnOps(ctx: ColumnOpsContext): ColumnOps {
  const { bridge, tableId, descriptionRef, capabilitiesRef } = ctx;
  const { pushUndo, sameIdentity } = ctx;
  // The relink's drop: a failure of the previous table must not surface
  // over the fresh one's grid (the undo entry stands guarded by the
  // history's own identity).
  const noteError = (operationError: unknown) => {
    if (sameIdentity()) ctx.noteError(operationError);
  };

  /** The column's live revision (the patch's CAS stand — the stale patch
   *  rejects with `conflict` instead of silently overwriting). */
  const revisionOf = (columnId: string): string | undefined =>
    descriptionRef.current?.columns.find((column) => column.id === columnId)?.revision;

  /** The patch's write context (the CAS over the live revision; the absent
   *  revision stands the LWW default). */
  const patchContext = (columnId: string): MutationContext => {
    const context = newMutationContext();
    const revision = revisionOf(columnId);
    return revision === undefined ? context : { ...context, expectedRevision: revision };
  };

  /** The patch's write over the CAS: a concurrent writer's `conflict`
   *  stands the fresh schema read + one retry over the new revision (the
   *  user's patch lands on top of the concurrent state, never silently
   *  overwriting it unseen). */
  const updateColumnWithCas = async (
    columnId: string,
    patch: Partial<Omit<Column, "id" | "revision">>
  ): Promise<void> => {
    try {
      await bridge.updateColumn(tableId, columnId, patch, patchContext(columnId));
      return;
    } catch (operationError) {
      if (!isBridgeError(operationError) || operationError.code !== "conflict") throw operationError;
    }
    descriptionRef.current = await bridge.describeTable(tableId);
    await bridge.updateColumn(tableId, columnId, patch, patchContext(columnId));
  };

  const addColumn = async (
    column: BridgeColumn,
    enumOptions?: EnumOptionInput[],
    afterColumnId?: string
  ): Promise<string> => {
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
      noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
    // Without the `columnRestore` capability the consumer's
    // `deleteColumn` destroys the column's data — the removal is NOT
    // undoable and never enters the stack. A system role's show / hide
    // pair stands no column restore: the add-column menu re-shows the
    // role, so the create enters no undo entry.
    if (column.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
      pushUndo(
        {
          label: `create column ${liveColumnId}`,
          forward: async () => {
            const redoReceipt = await bridge.createColumn(
              tableId,
              { column: spec, ...(afterColumnId !== undefined ? { afterColumnId } : {}) },
              newMutationContext()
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

  const updateColumn = async (columnId: string, patch: Partial<Omit<BridgeColumn, "id" | "name">>): Promise<void> => {
    const current = descriptionRef.current?.columns.find((entry) => entry.id === columnId);
    const wirePatch = columnPatchOf(current, patch);
    if (current === undefined || wirePatch === null) return;
    // The pre-patch attributes (the inverse's restore — the patched keys
    // only).
    const previous: Record<string, unknown> = {
      ...(current.operators !== undefined ? { operators: [...current.operators] } : {}),
      ...(current.reference !== undefined ? { reference: { ...current.reference } } : {}),
      ...(current.numberDisplay !== undefined ? { numberDisplay: { ...current.numberDisplay } } : {}),
    };
    try {
      await updateColumnWithCas(columnId, wirePatch);
      pushUndo(
        {
          label: `update column ${columnId}`,
          forward: async () => {
            // The CAS stands the live revision (the previous write bumped it).
            await updateColumnWithCas(columnId, wirePatch);
          },
          inverse: async () => {
            const restore: Partial<Omit<Column, "id" | "revision">> = {};
            for (const key of Object.keys(wirePatch)) {
              const value = previous[key];
              if (value !== undefined) (restore as Record<string, unknown>)[key] = value;
            }
            await updateColumnWithCas(columnId, restore);
          },
        },
        bridge,
        tableId
      );
    } catch (operationError) {
      noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const deleteColumn = async (columnId: string): Promise<void> => {
    const target = descriptionRef.current?.columns.find((entry) => entry.id === columnId);
    if (target === undefined) return;
    try {
      await bridge.deleteColumn(tableId, columnId, newMutationContext());
      // Without the `columnRestore` capability the removal is NOT
      // undoable (the same stand as the row removal without the
      // `rowRestore`). A system role's delete stands the consumer's hide:
      // nothing is restored, the add-column menu re-shows the role.
      if (target.system === undefined && capabilitiesRef.current.includes("columnRestore")) {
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
      noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const renameColumn = async (columnId: string, name: string): Promise<void> => {
    const current = descriptionRef.current?.columns.find((entry) => entry.id === columnId);
    if (current === undefined || current.name === name) return;
    try {
      await updateColumnWithCas(columnId, { name });
      pushUndo(
        {
          label: `rename column ${columnId}`,
          forward: async () => {
            await updateColumnWithCas(columnId, { name });
          },
          inverse: async () => {
            await updateColumnWithCas(columnId, { name: current.name });
          },
        },
        bridge,
        tableId
      );
    } catch (operationError) {
      noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  const renameTable = async (name: string): Promise<void> => {
    const previous = descriptionRef.current?.table.name;
    if (previous === undefined || previous === name) return;
    try {
      await bridge.renameTable(tableId, { name }, newMutationContext());
      pushUndo(
        {
          label: `rename table to ${name}`,
          forward: async () => {
            await bridge.renameTable(tableId, { name }, newMutationContext());
          },
          inverse: async () => {
            await bridge.renameTable(tableId, { name: previous }, newMutationContext());
          },
        },
        bridge,
        tableId
      );
    } catch (operationError) {
      noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  return { addColumn, updateColumn, deleteColumn, renameColumn, renameTable };
}

export { createColumnOps };
export type { ColumnOps };
