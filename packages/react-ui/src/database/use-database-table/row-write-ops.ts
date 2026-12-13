/**
 * The single-row's cell writes (the insert / the update) over the bridge:
 * the fresh `operationId`'s write, the optimistic apply (the update), the
 * no-op's equality guard (the unchanged patch stands no write — no bridge
 * call, no refetch, no no-op undo entry), and the forward-only undo entry
 * (the inverse covers the edited keys only).
 */
import { BridgeError, toBridgeError } from "../bridge";
import { findInsertedRow } from "./insert-tracker";
import type { RowOpsContext, RowRevision, UseDatabaseTable } from "./models";
import { applyOptimisticCells, captureCellUndo } from "./optimistic-cells";
import { recordReceiptRevisions, recordRowRevision } from "./row-revisions";
import { cellValueEqual, createAttemptContext, newMutationContext, rowOf } from "./utils";

interface RowWriteOps {
  insertRow: UseDatabaseTable["insertRow"];
  updateRow: UseDatabaseTable["updateRow"];
}

function createRowWriteOps(ctx: RowOpsContext): RowWriteOps {
  const { bridge, tableId, rowsRef, pendingRowRef, revisionsRef, capabilitiesRef, setPendingRow } = ctx;
  const { pushUndo, refresh, noteError, casOf, captureTail } = ctx;

  const insertRow = async (
    cells: Record<string, unknown> = {},
    options?: { beforeRowId?: string | null }
  ): Promise<string> => {
    const beforeRowId = options?.beforeRowId ?? null;
    // The row id is bridge-assigned (the `c-` / `r-` allocation), so the
    // insert waits for the receipt (no optimistic row id to reconcile).
    // The identity cell (the `let` the inverse reads) stands the row the
    // inverse addresses: the redo re-creates with a FRESH id (a fresh
    // logical operation), so every inverse stands the row the last
    // forward actually created.
    const tail = captureTail();
    let liveRowId: string;
    let createdCells: Record<string, unknown> = {};
    let createdRevision: RowRevision | undefined;
    let committedSeq = 0;
    let verifiedSeq = 0;
    const context = newMutationContext();
    const insert = ctx.inserts.begin(context.operationId);
    try {
      const receipt = await bridge.batchRows(tableId, { ops: [{ op: "create", row: cells, beforeRowId }] }, context);
      const created = receipt.result.rows[0];
      if (created === undefined) {
        throw new BridgeError("unavailable", "The insert's receipt carries no created row.");
      }
      liveRowId = created.id;
      committedSeq = receipt.committedSeq;
      // The superseded session's drop: the receipt of the previous table
      // or of the dead one (the fatal death, the retry's revival past it)
      // stands no revision seeding, no undo entry, no refetch over the
      // fresh / broken grid.
      if (!tail() || !insert.accept(liveRowId)) return liveRowId;
      const pageSeq = ctx.pageRef.current.asOfSeq;
      if (
        pageSeq > receipt.committedSeq &&
        !insert.covered(pageSeq) &&
        insert.fresh(pageSeq) &&
        !rowsRef.current.some((row) => row.rowId === liveRowId)
      ) {
        let found: boolean | undefined;
        try {
          found = await findInsertedRow(
            bridge,
            tableId,
            liveRowId,
            pageSeq,
            () => tail() && insert.current() && insert.fresh(pageSeq) && ctx.pageRef.current.asOfSeq <= pageSeq
          );
        } catch (error) {
          if (tail()) noteError(error);
        }
        if (!tail() || insert.deleted()) return liveRowId;
        if (!insert.fresh(pageSeq) || ctx.pageRef.current.asOfSeq > pageSeq) found = undefined;
        if (found === false) return liveRowId;
        if (found === true) verifiedSeq = pageSeq;
      }
      createdCells = { ...created.cells };
      recordReceiptRevisions(revisionsRef.current, receipt);
      recordRowRevision(revisionsRef.current, liveRowId, created.revision, receipt.committedSeq);
      createdRevision = revisionsRef.current.get(liveRowId);
    } catch (operationError) {
      // The superseded session's drop: the failure belongs to the previous
      // table (or the dead one) — its note would land over the fresh /
      // broken grid's stand (the fatal error survives until the retry).
      if (tail()) noteError(operationError);
      throw toBridgeError(operationError); // the typed stand: the code stands the retry / the clear's decision
    } finally {
      insert.finish();
    }
    // The redo's attempt context: the retry of an ambiguous create (the
    // lost response) replays under the same operation id (the bridge's
    // dedup stands one row); a settled attempt stands a fresh id (a fresh
    // logical operation).
    const attempts = createAttemptContext();
    pushUndo(
      {
        label: `insert row ${liveRowId}`,
        forward: async () => {
          const receipt = await attempts.run((context) =>
            bridge.batchRows(tableId, { ops: [{ op: "create", row: cells, beforeRowId }] }, context)
          );
          const created = receipt.result.rows[0];
          if (created !== undefined) liveRowId = created.id;
        },
        inverse: async () => {
          await bridge.batchRows(tableId, { ops: [{ op: "delete", rowId: liveRowId }] }, newMutationContext());
        },
      },
      bridge,
      tableId
    );
    const insertedRowId = liveRowId;
    refresh((snapshot) => {
      if (!insert.current() || snapshot.page.rows.some((row) => row.id === insertedRowId)) return;
      const seq = snapshot.page.asOfSeq;
      const publish = () => {
        if (
          !tail() ||
          !insert.current() ||
          !insert.fresh(Math.max(seq, committedSeq)) ||
          ctx.pageRef.current.asOfSeq > seq
        )
          return;
        if (createdRevision !== undefined) {
          recordRowRevision(revisionsRef.current, insertedRowId, createdRevision.revision, createdRevision.asOfSeq);
        }
        setPendingRow({ rowId: insertedRowId, cells: { ...createdCells } });
      };
      if (!insert.fresh(Math.max(seq, committedSeq))) return;
      if (seq <= committedSeq || seq <= verifiedSeq || insert.covered(seq)) return publish();
      void findInsertedRow(
        bridge,
        tableId,
        insertedRowId,
        seq,
        () => tail() && insert.current() && insert.fresh(seq) && ctx.pageRef.current.asOfSeq <= seq
      ).then(
        (found) => {
          if (found) publish();
        },
        (error) => {
          if (tail()) noteError(error);
        }
      );
    });
    return liveRowId;
  };

  const updateRow = async (rowId: string, cells: Record<string, unknown>, expectedRevision?: string): Promise<void> => {
    // The effective stand (the committed page row, else the pending row):
    // the filtered-out row stands no entry over rowsRef, and the no-op
    // guard / the undo entry must not strand over its absent entry.
    const tail = captureTail();
    const current = rowOf(rowsRef, pendingRowRef, rowId);
    const cleaned = cleanCells(cells);
    // The unchanged patch stands no write (no bridge call, no refetch,
    // no no-op undo entry): the guard stands before the optimistic apply
    // (an unknown row — filtered out — commits as usual).
    if (
      current !== undefined &&
      Object.entries(cleaned).every(([key, value]) => cellValueEqual(current.cells[key], value))
    ) {
      return;
    }
    const patches = [{ rowId, cells: cleaned }];
    const restore = captureCellUndo(ctx, patches);
    const settle = applyOptimisticCells(ctx, patches);
    try {
      const receipt = await bridge.batchRows(
        tableId,
        // The pinned revision (the draft session's open stand) stands
        // the CAS over it — but only over a negotiated `cas` capability:
        // a baseline bridge stands the LWW default (no expectedRevision
        // on the wire, pin or no pin); without a pin the live revision
        // stands (`casOf`).
        {
          ops: [
            {
              op: "update",
              rowId,
              cells: cleaned,
              ...(expectedRevision !== undefined && capabilitiesRef.current.includes("cas")
                ? { expectedRevision }
                : casOf(rowId)),
            },
          ],
        },
        newMutationContext()
      );
      // The superseded session's drop: the commit of the previous table or
      // of the dead one — the revision map, the entry and the refetch
      // belong to it.
      if (!tail()) return;
      const { committedSeq } = receipt;
      settle(committedSeq);
      recordReceiptRevisions(revisionsRef.current, receipt);
      if (current !== undefined) {
        pushUndo(
          {
            label: `update row ${rowId}`,
            forward: async () => {
              await bridge.batchRows(tableId, { ops: [{ op: "update", rowId, cells: cleaned }] }, newMutationContext());
            },
            inverse: async () => {
              const [patch] = restore(committedSeq);
              if (patch !== undefined) {
                await bridge.batchRows(tableId, { ops: [{ op: "update", ...patch }] }, newMutationContext());
              }
            },
          },
          bridge,
          tableId
        );
      }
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

  return { insertRow, updateRow };
}

/** The clean cells patch: the `undefined` values stand no write (the
 *  merge keeps the current cell). */
function cleanCells(cells: Record<string, unknown>): Record<string, unknown> {
  // The keys stand the bridge's column ids (the data's stand — the
  // null-prototype's map keeps a hostile `__proto__` the inert own entry).
  const patch = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(cells)) if (value !== undefined) patch[key] = value;
  return patch;
}

export { cleanCells, createRowWriteOps };
