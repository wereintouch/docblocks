/**
 * The column form's edit commit (the enum's options over the consumer's
 * dictionary table): the diff over the table's current rows (the matched's
 * name / color's updates, the removed's removals, the added's inserts, the
 * order's stand over the `moveRow`'s ops) + the column's name over the
 * `renameColumn` (the undo entry's stand). The bridge's calls stand direct
 * (the system table's rows keep no per-block undo — the create form's
 * table-creation contract). The commit's failure stands the form open (the
 * retry is the form's own save press) with the cause over the form's error
 * line + the catalog's re-read (the partial's stand).
 */
import type { DatabaseRating } from "docblocks-core";

import type { BatchOp, BridgeColumn, DatabaseBridge } from "../bridge";
import { ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN, toBridgeError } from "../bridge";
import { newMutationContext } from "../use-database-table";
import type { CatalogApproval, useDatabaseTable } from "../use-database-table";
import { ratingSettingsChanges } from "./column-form-draft";
import type { AddColumnFormDraft } from "./models";
import { loadFullPages } from "./use-ref-tables";

interface ColumnFormEditContext {
  bridge: DatabaseBridge;
  isCurrent: () => boolean;
  data: {
    table: { columns: readonly BridgeColumn[] } | null;
    renameColumn(columnId: string, name: string, approval?: CatalogApproval): Promise<void>;
    updateColumn: ReturnType<typeof useDatabaseTable>["updateColumn"];
    capabilities: readonly string[];
  };
  bumpCatalogRefresh: () => void;
  /** The projected reference watch's approval for this save. */
  refApproval?: AbortSignal;
  /** Bind each issued row ID as soon as its create commits. */
  onCreatedOption: (uid: string, rowId: string) => void;
  /** The form's close (the commit's success stand). */
  close: () => void;
  /** The commit's failure message (the form's error line). */
  onError: (message: string) => void;
}

function commitColumnFormEdit(
  ctx: ColumnFormEditContext,
  draft: AddColumnFormDraft,
  rating?: DatabaseRating
): Promise<void> {
  const { bridge, data, bumpCatalogRefresh, refApproval, onCreatedOption, close, onError } = ctx;
  const columnId = draft.editColumnId;
  const refTableId = draft.refPick;
  const column = data.table?.columns.find((entry) => entry.id === columnId);
  if (columnId === undefined || column === undefined) return Promise.resolve();
  if (rating !== undefined || draft.refKind === "row") {
    return (async () => {
      try {
        const { ratingAtOpen } = draft;
        if (rating !== undefined && ratingAtOpen !== undefined) {
          const changes = ratingSettingsChanges(ratingAtOpen.settings, rating);
          if (changes !== undefined) await data.updateColumn(columnId, { rating: changes });
        } else if (draft.refKind === "row" && column.refDisplayColumn !== draft.refDisplayColumn) {
          await data.updateColumn(columnId, { refDisplayColumn: draft.refDisplayColumn });
        }
        const name = draft.name.trim();
        if (ctx.isCurrent() && name !== column.name && name !== ratingAtOpen?.name.trim()) {
          await data.renameColumn(columnId, name);
        }
        close();
      } catch (error) {
        onError(toBridgeError(error).message);
      }
    })();
  }
  if (draft.refKind !== "enum" || refTableId === "") return Promise.resolve();
  const sendBatch = (ops: BatchOp[]) => {
    refApproval?.throwIfAborted();
    return bridge.batchRows(refTableId, { ops }, newMutationContext());
  };
  return (async () => {
    try {
      // A catalog diff requires all pages. Cursor retries that cannot
      // produce a complete catalog leave the form open without writing.
      const snapshot = await loadFullPages(bridge, refTableId, refApproval);
      refApproval?.throwIfAborted();
      // The consumer-declared catalog columns (the reference's
      // `displayColumnId` / `colorColumnId`) over the legacy `name` /
      // `color` convention's fallback (a catalog created before the
      // declaration).
      const nameColumnId =
        column.refDisplayColumn ?? snapshot.columns.find((entry) => entry.name === ENUM_OPTION_NAME_COLUMN)?.id;
      const colorColumnId =
        column.refColorColumn ?? snapshot.columns.find((entry) => entry.name === ENUM_OPTION_COLOR_COLUMN)?.id;
      const current: { rowId: string; name: string; color: string | null }[] = snapshot.rows.map((row) => ({
        rowId: row.id,
        name:
          nameColumnId !== undefined && typeof row.cells[nameColumnId] === "string"
            ? (row.cells[nameColumnId] as string)
            : row.id,
        color:
          colorColumnId !== undefined && typeof row.cells[colorColumnId] === "string"
            ? (row.cells[colorColumnId] as string)
            : null,
      }));
      const draftOptions = (draft.enumOptions ?? []).filter((option) => option.name.trim() !== "");
      // The seen's set (the form's open's snapshot — the options the user
      // saw over the prefill): the delete set is the seen minus the
      // kept, so an option added concurrently over the open form (in
      // `current`, not in the seen) survives the save (the user never
      // saw it — its removal would stand the silent-loss's stand). The
      // absent seen set (no prefill) stands the legacy full-replace.
      const seenRowIds = draft.enumSeenRowIds !== undefined ? new Set(draft.enumSeenRowIds) : null;
      const keptRowIds = new Set<string>();
      const cellOf = (option: { rowId?: string; name: string; color: string | null }): Record<string, unknown> => {
        // The cell's keys stand the bridge's column ids (the data's
        // stand — a hostile id stands the inert own entry, not the
        // prototype's write): the null-prototype's map.
        const cells = Object.create(null) as Record<string, unknown>;
        if (nameColumnId !== undefined) cells[nameColumnId] = option.name.trim();
        if (option.color !== null && colorColumnId !== undefined) cells[colorColumnId] = option.color;
        return cells;
      };
      // The mixed-batch stand (the negotiated capability): the creates /
      // the updates / the deletes stand ONE commit (the atomic stand —
      // the sequential calls stood the partial commit over the mid-list
      // failure); the moves stand the second commit (the created ids are
      // known only over the first receipt — the static batch stands no
      // reference to them). The absent capability stands the sequential
      // stand (the legacy's non-atomic stand).
      let createdIds: string[] = [];
      if (data.capabilities.includes("mixedBatch")) {
        const ops: BatchOp[] = [];
        // Created rows in the receipt follow the create ops' order.
        const createUids: (string | undefined)[] = [];
        for (const option of draftOptions) {
          if (option.rowId === undefined) {
            ops.push({ op: "create", row: cellOf(option), beforeRowId: null });
            createUids.push(option.uid);
            continue;
          }
          keptRowIds.add(option.rowId);
          const before = current.find((entry) => entry.rowId === option.rowId);
          if (before === undefined) continue;
          // The cell's keys stand the bridge's column ids (the data's
          // stand — a hostile id stands the inert own entry, not the
          // prototype's write): the null-prototype's map.
          const cells = Object.create(null) as Record<string, unknown>;
          if (before.name !== option.name.trim() && nameColumnId !== undefined)
            cells[nameColumnId] = option.name.trim();
          if (before.color !== (option.color ?? null) && colorColumnId !== undefined) {
            cells[colorColumnId] = option.color;
          }
          if (Object.keys(cells).length > 0) {
            ops.push({ op: "update", rowId: option.rowId, cells });
          }
        }
        for (const entry of current) {
          if (!keptRowIds.has(entry.rowId) && (seenRowIds === null || seenRowIds.has(entry.rowId))) {
            ops.push({ op: "delete", rowId: entry.rowId });
          }
        }
        if (ops.length > 0) {
          const created = await sendBatch(ops);
          createdIds = created.result.rows.map((row) => row.id);
          created.result.rows.forEach((row, index) => {
            const uid = createUids[index];
            if (uid !== undefined) onCreatedOption(uid, row.id);
          });
        }
      } else {
        const addedRowIds: string[] = [];
        for (const option of draftOptions) {
          if (option.rowId === undefined) {
            const created = await sendBatch([{ op: "create", row: cellOf(option), beforeRowId: null }]);
            const createdRowId = created.result.rows[0]!.id;
            addedRowIds.push(createdRowId);
            // A later sequential create can fail before the loop finishes.
            if (option.uid !== undefined) onCreatedOption(option.uid, createdRowId);
            continue;
          }
          keptRowIds.add(option.rowId);
          const before = current.find((entry) => entry.rowId === option.rowId);
          if (before === undefined) continue;
          // The cell's keys stand the bridge's column ids (the data's
          // stand — a hostile id stands the inert own entry, not the
          // prototype's write): the null-prototype's map.
          const cells = Object.create(null) as Record<string, unknown>;
          if (before.name !== option.name.trim() && nameColumnId !== undefined)
            cells[nameColumnId] = option.name.trim();
          if (before.color !== (option.color ?? null) && colorColumnId !== undefined) {
            cells[colorColumnId] = option.color;
          }
          if (Object.keys(cells).length > 0) {
            await sendBatch([{ op: "update", rowId: option.rowId, cells }]);
          }
        }
        for (const entry of current) {
          if (!keptRowIds.has(entry.rowId) && (seenRowIds === null || seenRowIds.has(entry.rowId))) {
            await sendBatch([{ op: "delete", rowId: entry.rowId }]);
          }
        }
        createdIds = addedRowIds;
      }
      // The order's stand (the draft order over the kept + the created):
      // the single batch's moves (the one commit — the no-op pair stands
      // the skip over the bridge's stand). The created id's index stands
      // the new option's own order (the draft's position over the mixed
      // kept / new list is not the created's index).
      let addedIndex = 0;
      const orderedIds = draftOptions.map((option) => option.rowId ?? createdIds[addedIndex++]);
      const moveOps: BatchOp[] = [];
      for (let i = 0; i < orderedIds.length - 1; i++) {
        const rowId = orderedIds[i];
        const beforeRowId = orderedIds[i + 1];
        if (rowId === undefined || beforeRowId === undefined) continue;
        moveOps.push({ op: "move", rowId, beforeRowId });
      }
      if (moveOps.length > 0) {
        await sendBatch(moveOps);
      }
      refApproval?.throwIfAborted();
      if (column.name !== draft.name.trim()) {
        if (refApproval)
          await data.renameColumn(columnId, draft.name.trim(), { signal: refApproval, tableId: refTableId });
        else await data.renameColumn(columnId, draft.name.trim());
      }
      refApproval?.throwIfAborted();
      close();
    } catch (error) {
      if (refApproval?.aborted) return;
      // The commit's failure: the form stands open with the cause (the
      // retry is the form's own save press); the partial's stand (the
      // mixed batch's atomic commit + the move's second commit) re-reads
      // the catalog (the move over the failed batch stands applied).
      onError(toBridgeError(error).message);
      bumpCatalogRefresh();
    }
  })();
}

export { commitColumnFormEdit };
export type { ColumnFormEditContext };
