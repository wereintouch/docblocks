/** One authoritative table store, ledger and outbox serve both wire profiles.
 * Profile selection belongs to a handle, never to the shared table. */
import type { DatabaseBridge, MutationReceipt } from "docblocks-react-ui";

import type { Snapshot } from "../bridge-snapshot";
import { buildMoveCard } from "./board/move";
import { buildBoardReads } from "./board/read";
import { batchRows, undeleteRows } from "./bridge-rows";
import { createColumn, deleteColumn, restoreDeletedColumn, updateColumn } from "./bridge-schema";
import { queryNextPage, resolveRowDisplay, snapshotTable } from "./bridge-snapshot";
import { gcTable, getOperationStatus, replayTable, subscribeTable } from "./bridge-subscribe";
import { createTable, describeProtocol, describeTable, listTables, renameTable } from "./bridge-tables";
import { buildConversions } from "./conversion-engine";
import { type MemoryBridgeCore, buildCore } from "./core";
import { queryFingerprintOf } from "./cursor";
import { createFormulasExtension } from "./formulas";
import { createMemoryHistory } from "./history";
import type { ImportSession } from "./imports/models";
import { createImportStore } from "./imports/store";
import type { MemoryBridgeOptions } from "./models";
import { captureSnapshot } from "./persistence";
import { projectReceipt, requireCompatible, requireRestorable } from "./projection";
import { liveRows } from "./rows";
import { getViewStore } from "./views";

interface MemoryDatabaseBridge extends DatabaseBridge {
  getRowCount(tableId: string): number | undefined;
  /** Tombstone collection is invisible to the public stream. */
  gcTable(tableId: string): void;
  /** Persistence uses the backing store, not a projected result. */
  captureSnapshot(): Snapshot;
}

function bindProfile(
  core: MemoryBridgeCore,
  exact: boolean,
  onSubscribe?: MemoryBridgeOptions["onSubscribe"]
): DatabaseBridge {
  const check = (id: string) => requireCompatible(core.tableOf(id), exact);
  const reply = <T>(receipt: MutationReceipt<T>) => projectReceipt(core, receipt, exact);
  return {
    describeProtocol: () => describeProtocol(core),
    listTables: () => listTables(core),
    createTable: async (input, ctx) => reply(createTable(core, input, ctx)),
    async renameTable(id, input, ctx) {
      check(id);
      return reply(await renameTable(core, id, input, ctx));
    },
    async describeTable(id) {
      check(id);
      return describeTable(core, id);
    },
    snapshotTable: (id, query) => snapshotTable(core, id, query, exact),
    queryNextPage: (id, input) => queryNextPage(core, id, input, exact),
    async createColumn(id, input, ctx) {
      check(id);
      return reply(createColumn(core, id, input, ctx));
    },
    async updateColumn(id, columnId, patch, ctx) {
      check(id);
      return reply(await updateColumn(core, id, columnId, patch, ctx));
    },
    async deleteColumn(id, columnId, ctx) {
      check(id);
      return reply(await deleteColumn(core, id, columnId, ctx));
    },
    async restoreDeletedColumn(id, columnId, ctx) {
      requireRestorable(core.tableOf(id), columnId, exact);
      return reply(await restoreDeletedColumn(core, id, columnId, ctx));
    },
    resolveRowDisplay: (id, input) => resolveRowDisplay(core, id, input, exact),
    async batchRows(id, input, ctx) {
      requireCompatible(core.tableOf(id), exact, input.ops);
      return reply(batchRows(core, id, input, ctx, exact));
    },
    async undeleteRows(id, input, ctx) {
      check(id);
      return reply(await undeleteRows(core, id, input, ctx, exact));
    },
    subscribeTable(id, input, observer) {
      onSubscribe?.(id, input, observer);
      return subscribeTable(core, id, input, observer, exact);
    },
    getOperationStatus: (operationId) => getOperationStatus(core, operationId, exact),
  };
}

const stores = new WeakMap<
  MemoryDatabaseBridge,
  {
    core: MemoryBridgeCore;
    imports: ReturnType<typeof createImportStore>;
    beforeFormulaDispatch: MemoryBridgeOptions["beforeFormulaDispatch"];
    onSubscribe: MemoryBridgeOptions["onSubscribe"];
  }
>();

function storeOf(memory: MemoryDatabaseBridge) {
  const store = stores.get(memory);
  if (!store) throw new Error("A projection requires an original memory bridge.");
  return store;
}

/** Reopening a handle in one demo session preserves its inverse credentials.
 * Another wrapper shares data, receipts and named views, but not those keys. */
function extensionsForDemo(memory: MemoryDatabaseBridge, readOnly = false, access?: ImportSession) {
  const { core, imports, onSubscribe, beforeFormulaDispatch } = storeOf(memory);
  const sessionId = crypto.randomUUID();
  const idempotent: MemoryBridgeCore["idempotent"] = (ctx, fingerprint, execute) =>
    core.idempotent(ctx, fingerprint, execute, sessionId);
  const scoped = { ...core, originSessionId: sessionId, idempotent };
  const session = { ...scoped, history: createMemoryHistory(scoped) };
  const grants = { read: true, editData: !readOnly, saveCommonView: !readOnly, managePersonalViews: true };
  const ownerId = access?.ownerId ?? (readOnly ? "demo-viewer" : "demo");
  return {
    imports: imports(access ?? { ownerId, canImport: !readOnly }),
    beforeFormulaDispatch,
    hasReceipt: (operationId: string) => core.idempotency.has(operationId),
    bridge: bindProfile(session, true, onSubscribe),
    replayTable: (id: string, afterSeq: number) => replayTable(core, id, afterSeq, true),
    formulas: createFormulasExtension(session),
    history: session.history.extension,
    conversions: buildConversions(session, ownerId),
    board: { ...buildBoardReads(session, grants), moveCard: buildMoveCard(session, grants) },
    views: getViewStore(core).session({ ownerId, sessionId, grants }),
  };
}

function createMemoryDatabaseBridge(options: MemoryBridgeOptions = {}): MemoryDatabaseBridge {
  const core = buildCore(options);
  const bridge: MemoryDatabaseBridge = {
    ...bindProfile(core, false, options.onSubscribe),
    getRowCount(tableId) {
      const table = core.tables.get(tableId);
      return table === undefined ? undefined : liveRows(table).length;
    },
    gcTable: (id) => gcTable(core, id),
    captureSnapshot: () => captureSnapshot(core.tables),
  };
  const cursorKey = new TextEncoder().encode(queryFingerprintOf(core.cursorKey, { profile: "exact-v1" }));
  stores.set(bridge, {
    core: { ...core, cursorKey },
    imports: createImportStore(core, options),
    beforeFormulaDispatch: options.beforeFormulaDispatch,
    onSubscribe: options.onSubscribe,
  });
  return bridge;
}

export { createMemoryDatabaseBridge, extensionsForDemo };
export type { MemoryDatabaseBridge };
