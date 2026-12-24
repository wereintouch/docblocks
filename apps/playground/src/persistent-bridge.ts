/** The playground persists live table data. Events, operation receipts and soft-delete history belong to one tab session. */
import { newMutationContext } from "docblocks-react-ui";
import type { DatabaseBridge } from "docblocks-react-ui";

import { STORAGE_KEY, backupSnapshot, loadSnapshot } from "./bridge-snapshot";
import { createMemoryDatabaseBridge } from "./memory-bridge";
import type { MemoryDatabaseBridge } from "./memory-bridge";

const SAVE_DEBOUNCE_MS = 150;

function initializeBridge(): MemoryDatabaseBridge {
  const stored = loadSnapshot();
  let persistenceDisabled = stored === undefined;
  let damaged = stored?.raw != null && stored.snapshot === undefined;
  let saveTimer: number | null = null;
  const memory = createMemoryDatabaseBridge({
    snapshot: stored?.snapshot,
    onRestoreError: () => {
      damaged = true;
    },
    onCommit: scheduleSave,
  });

  /** A reload inside the debounce window may omit the most recent commit. */
  function scheduleSave(): void {
    if (stored === undefined || persistenceDisabled) return;
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      if (damaged && (stored.raw === null || !backupSnapshot(stored.storage, stored.raw))) {
        persistenceDisabled = true;
        return;
      }
      try {
        stored.storage.setItem(STORAGE_KEY, JSON.stringify(memory.captureSnapshot()));
        damaged = false;
      } catch {
        // Storage can be unavailable or full; the in-memory session remains usable.
      }
    }, SAVE_DEBOUNCE_MS);
  }

  return memory;
}

interface PersistentDatabaseBridge extends DatabaseBridge {
  getRowCount(tableId: string): number | undefined;
}

/** Each tab session loads storage lazily and keeps its own receipts and save timer. */
function createPersistentDatabaseBridge(): PersistentDatabaseBridge {
  let memoryBridge: MemoryDatabaseBridge | null = null;
  const bridge = () => (memoryBridge ??= initializeBridge());
  return {
    describeProtocol: async () => bridge().describeProtocol(),
    listTables: async () => bridge().listTables(),
    createTable: async (input, ctx) => bridge().createTable(input, ctx),
    renameTable: async (tableId, input, ctx) => bridge().renameTable(tableId, input, ctx),
    describeTable: async (tableId) => bridge().describeTable(tableId),
    snapshotTable: async (tableId, query) => bridge().snapshotTable(tableId, query),
    queryNextPage: async (tableId, input) => bridge().queryNextPage(tableId, input),
    createColumn: async (tableId, input, ctx) => bridge().createColumn(tableId, input, ctx),
    updateColumn: async (tableId, columnId, patch, ctx) => bridge().updateColumn(tableId, columnId, patch, ctx),
    deleteColumn: async (tableId, columnId, ctx) => bridge().deleteColumn(tableId, columnId, ctx),
    restoreDeletedColumn: async (tableId, columnId, ctx) => bridge().restoreDeletedColumn(tableId, columnId, ctx),
    resolveRowDisplay: async (tableId, input) => bridge().resolveRowDisplay(tableId, input),
    batchRows: async (tableId, input, ctx) => bridge().batchRows(tableId, input, ctx),
    undeleteRows: async (tableId, input, ctx) => bridge().undeleteRows(tableId, input, ctx),
    subscribeTable: (tableId, input, observer) => bridge().subscribeTable(tableId, input, observer),
    getRowCount: (tableId) => bridge().getRowCount(tableId),
    getOperationStatus: async (operationId) => bridge().getOperationStatus(operationId),
  };
}

const persistentDatabaseBridge = createPersistentDatabaseBridge();

export { createPersistentDatabaseBridge, newMutationContext, persistentDatabaseBridge };
