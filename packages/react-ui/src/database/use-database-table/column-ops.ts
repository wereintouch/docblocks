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
import type { ColumnOpsContext, TailCheck } from "./models";
import { createAttemptContext, newMutationContext } from "./utils";

interface ColumnOps {
  addColumn: (column: BridgeColumn, enumOptions?: EnumOptionInput[], afterColumnId?: string) => Promise<string>;
  updateColumn: (columnId: string, patch: Partial<Omit<BridgeColumn, "id" | "name">>) => Promise<void>;
  deleteColumn: (columnId: string) => Promise<void>;
  renameColumn: (columnId: string, name: string) => Promise<void>;
  renameTable: (name: string) => Promise<void>;
}

function createColumnOps(ctx: ColumnOpsContext): ColumnOps {
  const { bridge, tableId, descriptionRef, capabilitiesRef } = ctx;
  const { pushUndo, captureTail } = ctx;
  // The superseded session's drop: a failure or the receipt of the previous
  // table (or of the dead one) surfaces / enters the undo stack nowhere
  // over the fresh / broken grid (the history's own identity stands the
  // relink's entry guard too).
  const noteError = (tail: TailCheck, operationError: unknown) => {
    if (tail()) ctx.noteError(operationError);
  };

  /** The column's live revision (the patch's CAS stand — the stale patch
   *  rejects with `conflict` instead of silently overwriting). */
  const revisionOf = (columnId: string): string | undefined =>
    descriptionRef.current?.columns.find((column) => column.id === columnId)?.revision;

  /** The patch's write context (the CAS over the live revision — but only
   *  over a negotiated `cas` capability: a baseline bridge stands the LWW
   *  default, no `expectedRevision` on the wire). */
  const patchContext = (columnId: string): MutationContext => {
    const context = newMutationContext();
    const revision = capabilitiesRef.current.includes("cas") ? revisionOf(columnId) : undefined;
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
    const context = patchContext(columnId);
    try {
      await bridge.updateColumn(tableId, columnId, patch, context);
      return;
    } catch (operationError) {
      if (
        context.expectedRevision === undefined ||
        !isBridgeError(operationError) ||
        operationError.code !== "conflict"
      ) {
        throw operationError;
      }
    }
    // The retry's fresh revision stands LOCAL to this operation: the
    // conflict's describe must not stand over the active session's
    // description — a relink may have replaced it with the current
    // table's schema, and the late read must not poison it (the retry
    // stays addressed to the operation's own table).
    const fresh = await bridge.describeTable(tableId);
    const revision = fresh.columns.find((column) => column.id === columnId)?.revision;
    await bridge.updateColumn(tableId, columnId, patch, {
      ...newMutationContext(),
      ...(revision !== undefined ? { expectedRevision: revision } : {}),
    });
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

  const updateColumn = async (columnId: string, patch: Partial<Omit<BridgeColumn, "id" | "name">>): Promise<void> => {
    const tail = captureTail();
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
      if (tail())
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

  const renameColumn = async (columnId: string, name: string): Promise<void> => {
    const tail = captureTail();
    const current = descriptionRef.current?.columns.find((entry) => entry.id === columnId);
    if (current === undefined || current.name === name) return;
    try {
      await updateColumnWithCas(columnId, { name });
      if (tail())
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
export type { ColumnOps };
