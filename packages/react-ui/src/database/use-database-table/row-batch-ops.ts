/**
 * The multi-row's batch cell writes (the batch update / the mixed paste):
 * the fresh `operationId`'s write over the ONE `batchRows` (one
 * transaction, one undo entry — the inverse restores every touched row /
 * the created rows' deletion over the single undo), the no-op's equality
 * guard over every touched cell (the all-unchanged batch stands no
 * write), and the optimistic apply over the updated rows (the creates
 * stand no optimistic pre-apply — the id is bridge-assigned, the rows
 * stand over the post-commit refresh).
 */
import { BridgeError, toBridgeError } from "../bridge";
import type { BatchOp } from "../bridge";
import type { RowOpsContext, UseDatabaseTable } from "./models";
import { applyOptimisticCells, captureCellUndo } from "./optimistic-cells";
import { cleanCells } from "./row-write-ops";
import { cellValueEqual, createAttemptContext, newMutationContext, rowOf } from "./utils";

interface RowBatchOps {
  updateRows: UseDatabaseTable["updateRows"];
  pasteRows: UseDatabaseTable["pasteRows"];
}

function createRowBatchOps(ctx: RowOpsContext, mixedPasteMessage: () => string): RowBatchOps {
  const { bridge, tableId, rowsRef, pendingRowRef, revisionsRef } = ctx;
  const { pushUndo, refresh, noteError, casOf, captureTail } = ctx;

  const updateRows = async (updates: Array<{ rowId: string; cells: Record<string, unknown> }>): Promise<void> => {
    if (updates.length === 0) return;
    const cleaned = updates.map(({ rowId, cells }) => ({ rowId, cells: cleanCells(cells) }));
    // The all-unchanged batch stands no write (the clear over an
    // already-empty region): the same equality guard as the single-row
    // path, over every touched cell (the effective stand — the pending
    // row's no-op stands the same no-write).
    if (
      cleaned.every(({ rowId, cells }) => {
        const row = rowOf(rowsRef, pendingRowRef, rowId);
        return (
          row !== undefined && Object.entries(cells).every(([key, value]) => cellValueEqual(row.cells[key], value))
        );
      })
    ) {
      return;
    }
    const tail = captureTail();
    const restore = captureCellUndo(ctx, cleaned);
    const settle = applyOptimisticCells(ctx, cleaned);
    try {
      const receipt = await bridge.batchRows(
        tableId,
        {
          ops: cleaned.map(({ rowId, cells }) => ({ op: "update", rowId, cells, ...casOf(rowId) })),
        },
        newMutationContext()
      );
      // The superseded session's drop: the commit of the previous table or
      // of the dead one — the revision map, the entry and the refetch
      // belong to it.
      if (!tail()) return;
      const { committedSeq } = receipt;
      settle(committedSeq);
      for (const [id, revision] of Object.entries(receipt.revisions)) revisionsRef.current.set(id, revision);
      pushUndo(
        {
          label: `update rows ${updates.map((entry) => entry.rowId).join(", ")}`,
          // The one entry for the whole batch: the inverse restores every
          // touched row over the single undo, the forward stands the
          // batch again over the single redo.
          forward: async () => {
            await bridge.batchRows(
              tableId,
              { ops: cleaned.map(({ rowId, cells }) => ({ op: "update", rowId, cells })) },
              newMutationContext()
            );
          },
          inverse: async () => {
            const patches = restore(committedSeq);
            if (patches.length === 0) return;
            await bridge.batchRows(
              tableId,
              { ops: patches.map(({ rowId, cells }) => ({ op: "update", rowId, cells })) },
              newMutationContext()
            );
          },
        },
        bridge,
        tableId
      );
      refresh();
    } catch (operationError) {
      // The superseded session's drop: the rollback + the note stand the
      // previous table's (or the dead one's) failure, not the fresh /
      // broken grid's state.
      if (tail()) {
        settle();
        noteError(operationError);
        refresh();
      }
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  /** The mixed paste: the visible rows' updates (from the active row down)
   *  + the overflow's creates — ONE `batchRows` (one transaction, one undo
   *  entry). The updates stand the optimistic apply (the instant cells);
   *  the creates stand no optimistic pre-apply (the id is bridge-assigned
   *  — the rows stand over the post-commit refresh). Returns the created
   *  rows' ids. */
  const pasteRows: UseDatabaseTable["pasteRows"] = async (input) => {
    const { updates, creates, beforeRowId } = input;
    if (updates.length === 0 && creates.length === 0) return [];
    const cleaned = updates.map(({ rowId, cells }) => ({ rowId, cells: cleanCells(cells) }));
    // The all-unchanged updates + no creates stands no write (the empty
    // clipboard's no-op — the same equality guard as the batch update's,
    // over the effective stand).
    const updatesChanged = cleaned.some(({ rowId, cells }) => {
      const row = rowOf(rowsRef, pendingRowRef, rowId);
      return row === undefined || !Object.entries(cells).every(([key, value]) => cellValueEqual(row.cells[key], value));
    });
    if (!updatesChanged && creates.length === 0) return [];
    if (cleaned.length > 0 && creates.length > 0 && !ctx.capabilitiesRef.current.includes("mixedBatch")) {
      const error = new BridgeError("validation", mixedPasteMessage());
      noteError(error);
      throw error;
    }
    const tail = captureTail();
    const restore = captureCellUndo(ctx, cleaned);
    const settle = applyOptimisticCells(ctx, cleaned);
    // The created rows' identity (the inverse's delete + the redo's
    // fresh-id re-create stand the rows the last commit actually
    // created).
    let liveRowIds: string[] = [];
    try {
      const ops: BatchOp[] = [
        ...cleaned.map(({ rowId, cells }) => ({ op: "update" as const, rowId, cells, ...casOf(rowId) })),
        ...creates.map((row) => ({ op: "create" as const, row, beforeRowId })),
      ];
      const receipt = await bridge.batchRows(tableId, { ops }, newMutationContext());
      // The superseded session's drop: the commit of the previous table or
      // of the dead one — the created rows' ids, the revision map, the
      // entry and the refetch belong to it.
      if (!tail()) return [];
      const { committedSeq } = receipt;
      settle(committedSeq);
      // The receipt's `rows` stand the created rows over the create
      // op's order (the contract's stand) — the created rows are the
      // ones NOT in the update set (the create's id is fresh; the
      // updated rows keep theirs — the filter stands the guard over
      // a bridge that would stand the wider set).
      const updatedIds = new Set(cleaned.map((entry) => entry.rowId));
      liveRowIds = receipt.result.rows.filter((row) => !updatedIds.has(row.id)).map((row) => row.id);
      for (const [id, revision] of Object.entries(receipt.revisions)) revisionsRef.current.set(id, revision);
      // The redo's attempt context: the retry of an ambiguous paste (the
      // committed batch's lost response) replays under the same operation
      // id — the bridge's dedup stands one effect, never a duplicate
      // create; a settled attempt stands a fresh id (a fresh logical
      // operation).
      const attempts = createAttemptContext();
      pushUndo(
        {
          label: `paste (${cleaned.length} updates + ${creates.length} creates)`,
          forward: async () => {
            const redoReceipt = await attempts.run((context) =>
              bridge.batchRows(
                tableId,
                {
                  ops: [
                    ...cleaned.map(({ rowId, cells }) => ({ op: "update" as const, rowId, cells })),
                    ...creates.map((row) => ({ op: "create" as const, row, beforeRowId })),
                  ],
                },
                context
              )
            );
            liveRowIds = redoReceipt.result.rows.filter((row) => !updatedIds.has(row.id)).map((row) => row.id);
          },
          inverse: async () => {
            // The inverse: the created rows' deletion + the updates'
            // restore (the edited keys' pre-operation values) — one
            // batch (the paste's one-op undo stand).
            const ops: BatchOp[] = [];
            if (creates.length > 0) ops.push(...liveRowIds.map((rowId) => ({ op: "delete", rowId }) as const));
            ops.push(...restore(committedSeq).map(({ rowId, cells }) => ({ op: "update", rowId, cells }) as const));
            if (ops.length === 0) return;
            await bridge.batchRows(tableId, { ops }, newMutationContext());
          },
        },
        bridge,
        tableId
      );
      refresh();
      return liveRowIds;
    } catch (operationError) {
      // The superseded session's drop: the rollback + the note stand the
      // previous table's (or the dead one's) failure, not the fresh /
      // broken grid's state.
      if (tail()) {
        settle();
        noteError(operationError);
        refresh();
      }
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    }
  };

  return { updateRows, pasteRows };
}

export { createRowBatchOps };
export type { RowBatchOps };
