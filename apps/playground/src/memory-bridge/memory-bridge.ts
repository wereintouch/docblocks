/**
 * The in-memory reference bridge: the harness's single-process `DatabaseBridge`
 * (the consumer-side stand of the normative contract) that demonstrates it
 * end to end — the
 * snapshot → subscribe(`afterSeq = R`) → replay → live bootstrap, the
 * append-only per-table envelope stream (one committed transaction → one
 * `seq` / `prevSeq`, the replay gap is the envelope's absence), the
 * structured errors, the idempotent writes, and the atomic mixed batch with
 * the order-key allocation + the in-transaction rebalance.
 *
 * The contract stands this implementation pins:
 * - `snapshotTable` is the sole initial read; its `page.asOfSeq` is the `R`
 *  both the schema and the page represent. `queryNextPage` only follows the
 *  opaque cursor signed under the instance's key and bound to `R` + the
 *  query fingerprint; a tampered payload / a foreign key / any commit that
 *  advanced the table's public head after `R` rejects with `cursor_expired`.
 * - the envelope is appended to the outbox BEFORE the live notification —
 *  the subscriber never sees an event it cannot replay.
 * - the `commit` and the `invalidate` envelopes both stand the explicit
 *  rebaseline: the caller takes a fresh snapshot (the in-place refill is
 *  not a stand).
 * - idempotency: the same `operationId` + the same canonical body returns
 *  the stored receipt without a second effect; the same id with a different
 *  body rejects with `idempotency_conflict`; an id past the retention
 *  horizon rejects with `idempotency_expired` and is never re-executed.
 * - `batchRows` is one atomic operation: every op is validated before any
 *  mutation lands, and a failure restores the pre-batch state (no partial
 *  envelope). The first unexecutable op carries its `ops[i]` path.
 * - the order key allocation follows the normative candidates (head = the
 *  right bound − 1, middle = the mean, tail = the left bound + 1); a
 *  collapse / occupancy triggers the full baseline rebalance within the
 *  same transaction — the order is rewritten, the op is written exactly
 *  once, and the batch publishes one `invalidate` envelope instead of the
 *  row frames (the canonical receipt still stands).
 * - soft delete: the tombstone (the `deletedAt` stamp) keeps the row's
 *  cells; `gcTable` is the reference stand of the consumer-side GC — it is
 *  invisible (no envelope, no head advance), and a restore of a GC'd row
 *  stands the safe `not_found`.
 * - the cell value is the single source of truth: no denormalized display
 *  fields exist in the bridge's state.
 *
 * The layout stands over the core (the shared state + the stateful
 * primitives) and the thematic modules: the query pipeline, the row /
 * table helpers, the column-schema helpers, and the bridge's operations
 * (the tables, the read path, the schema, the rows, the subscription).
 */
import type { BoardExtension, ConversionsExtension, DatabaseBridge, ViewsExtension } from "docblocks-react-ui";

import type { Snapshot } from "../bridge-snapshot";
import { buildMoveCard } from "./board/move";
import { buildBoardReads } from "./board/read";
import { batchRows, undeleteRows } from "./bridge-rows";
import { createColumn, deleteColumn, restoreDeletedColumn, updateColumn } from "./bridge-schema";
import { queryNextPage, resolveRowDisplay, snapshotTable } from "./bridge-snapshot";
import { gcTable, getOperationStatus, replayTable, subscribeTable } from "./bridge-subscribe";
import { createTable, describeProtocol, describeTable, listTables, renameTable } from "./bridge-tables";
import { buildConversions } from "./conversion-engine";
import { buildCore } from "./core";
import { createFormulasExtension } from "./formulas";
import type { MemoryBridgeOptions } from "./models";
import { captureSnapshot } from "./persistence";
import { liveRows } from "./rows";
import { getViewStore } from "./views";

/** The reference bridge's public surface (the contract + the GC test stand). */
interface MemoryDatabaseBridge extends DatabaseBridge {
  /** The consumer's synchronous authoritative count of live rows. */
  getRowCount(tableId: string): number | undefined;
  /** The reference stand of the consumer-side tombstone GC: drops the rows
   *  past the `tombstoneRetentionMs`. Invisible — no envelope, no head
   *  advance; the public stream stands unchanged. */
  gcTable(tableId: string): void;
  /** A detached snapshot of all live data, independent of the current event stream. */
  captureSnapshot(): Snapshot;
}

/** Exact writes belong only to the isolated projection fixture, not the classic persistent bridge. */
const demoExtensions = new WeakMap<
  MemoryDatabaseBridge,
  {
    conversions: ConversionsExtension;
    views: ViewsExtension;
    viewerViews: ViewsExtension;
    board: BoardExtension;
    viewerBoard: BoardExtension;
    replayTable: (tableId: string, afterSeq: number) => ReturnType<typeof replayTable>;
  }
>();

function extensionsForDemo(bridge: MemoryDatabaseBridge) {
  return demoExtensions.get(bridge);
}

function createMemoryDatabaseBridge(options: MemoryBridgeOptions = {}): MemoryDatabaseBridge {
  const core = buildCore(options);

  const bridge: MemoryDatabaseBridge = {
    describeProtocol: () => describeProtocol(core),
    listTables: () => listTables(core),
    // The write commits stand synchronous internally (the enum catalog's
    // single-turn atomicity — see the ops' contracts); the surface keeps
    // the contract's promise shape.
    createTable: async (input, ctx) => createTable(core, input, ctx),
    renameTable: (tableId, input, ctx) => renameTable(core, tableId, input, ctx),
    describeTable: (tableId) => describeTable(core, tableId),
    snapshotTable: (tableId, query) => snapshotTable(core, tableId, query),
    queryNextPage: (tableId, input) => queryNextPage(core, tableId, input),
    createColumn: async (tableId, input, ctx) => createColumn(core, tableId, input, ctx),
    updateColumn: (tableId, columnId, patch, ctx) => updateColumn(core, tableId, columnId, patch, ctx),
    deleteColumn: (tableId, columnId, ctx) => deleteColumn(core, tableId, columnId, ctx),
    restoreDeletedColumn: (tableId, columnId, ctx) => restoreDeletedColumn(core, tableId, columnId, ctx),
    resolveRowDisplay: (tableId, input) => resolveRowDisplay(core, tableId, input),
    batchRows: async (tableId, input, ctx) => batchRows(core, tableId, input, ctx),
    undeleteRows: (tableId, input, ctx) => undeleteRows(core, tableId, input, ctx),
    subscribeTable: (tableId, input, observer) => subscribeTable(core, tableId, input, observer),
    getOperationStatus: (operationId) => getOperationStatus(core, operationId),
    extensions: {
      formulas: createFormulasExtension(core),
      history: core.history.extension,
    },
    getRowCount: (tableId) => {
      const table = core.tables.get(tableId);
      return table === undefined ? undefined : liveRows(table).length;
    },
    gcTable: (tableId) => gcTable(core, tableId),
    captureSnapshot: () => captureSnapshot(core.tables),
  };

  const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };
  const viewer = { ...grants, editData: false, saveCommonView: false };
  demoExtensions.set(bridge, {
    replayTable: (tableId, afterSeq) => replayTable(core, tableId, afterSeq),
    conversions: buildConversions(core, "demo"),
    board: { ...buildBoardReads(core, grants), moveCard: buildMoveCard(core, grants) },
    viewerBoard: { ...buildBoardReads(core, viewer), moveCard: buildMoveCard(core, viewer) },
    views: getViewStore(core).session({
      ownerId: "demo",
      sessionId: core.originSessionId,
      grants,
    }),
    viewerViews: getViewStore(core).session({
      ownerId: "demo-viewer",
      sessionId: `${core.originSessionId}-viewer`,
      grants: viewer,
    }),
  });
  return bridge;
}

export { createMemoryDatabaseBridge, extensionsForDemo };
export type { MemoryDatabaseBridge };
