import type { DatabaseBridge, TableEvent } from "../bridge";

interface Insert {
  rowId?: string;
  deleted: boolean;
  createdSeq?: number;
  uncertainSeq: number;
}

/** A commit can reach the subscription before the create request returns.
 * Track only outstanding requests and the latest pending-row candidate,
 * never a history of unrelated row deletions. */
function createInsertTracker() {
  const active = new Map<string, Insert>();
  let candidate: Insert | undefined;
  let observedSeq = 0;
  return {
    begin(operationId: string) {
      const insert: Insert = { deleted: false, uncertainSeq: 0 };
      active.set(operationId, insert);
      return {
        finish: () => active.delete(operationId),
        accept(rowId: string) {
          if (insert.deleted) return false;
          insert.rowId = rowId;
          candidate = insert;
          return true;
        },
        current: () => candidate === insert && !insert.deleted,
        deleted: () => insert.deleted,
        fresh: (seq: number) => insert.uncertainSeq <= seq,
        covered: (seq: number) =>
          insert.createdSeq !== undefined && insert.uncertainSeq < insert.createdSeq && observedSeq >= seq,
      };
    },
    baseline(seq: number) {
      if (seq > observedSeq) {
        for (const insert of active.values()) insert.uncertainSeq = seq;
        if (candidate) candidate.uncertainSeq = seq;
      }
      observedSeq = seq;
    },
    observe(frame: TableEvent, onDelete: (rowId: string) => void) {
      observedSeq = frame.seq;
      if (frame.kind !== "commit") {
        for (const insert of active.values()) insert.uncertainSeq = frame.seq;
        if (candidate) candidate.uncertainSeq = frame.seq;
        return;
      }
      for (const event of frame.events) {
        if (event.type === "row.created") {
          const insert = active.get(frame.operationId);
          if (insert) {
            insert.rowId = event.payload.row.id;
            insert.createdSeq = frame.seq;
          }
        } else if (event.type === "row.deleted") {
          const { rowId } = event.payload;
          for (const insert of active.values()) if (insert.rowId === rowId) insert.deleted = true;
          if (candidate?.rowId === rowId) candidate.deleted = true;
          onDelete(rowId);
        }
      }
    },
    reset() {
      observedSeq = 0;
      active.clear();
      candidate = undefined;
    },
  };
}

async function findInsertedRow(
  bridge: DatabaseBridge,
  tableId: string,
  rowId: string,
  minimumSeq: number,
  current: () => boolean
): Promise<boolean | undefined> {
  const snapshot = await bridge.snapshotTable(tableId, {});
  let page = snapshot.page;
  const { asOfSeq, queryFingerprint } = page;
  if (!current() || asOfSeq < minimumSeq) return undefined;
  const cursors = new Set<string>();
  while (true) {
    if (page.rows.some((row) => row.id === rowId)) return true;
    const cursor = page.nextCursor;
    if (cursor === null) return false;
    if (cursors.has(cursor)) return undefined;
    cursors.add(cursor);
    page = await bridge.queryNextPage(tableId, { cursor, asOfSeq, queryFingerprint });
    if (!current() || page.asOfSeq !== asOfSeq || page.queryFingerprint !== queryFingerprint) return undefined;
  }
}

type InsertTracker = ReturnType<typeof createInsertTracker>;

export { createInsertTracker, findInsertedRow };
export type { InsertTracker };
