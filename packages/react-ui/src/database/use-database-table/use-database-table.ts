import { useCallback, useRef, useState } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type {
  BridgeErrorCode,
  BridgeTableDescription,
  DatabaseBridge,
  FilterInput,
  ProtocolCapability,
  SortInput,
  TableDescription,
  TableSnapshot,
} from "../bridge";
import { toBridgeError } from "../bridge";
import { createColumnOps } from "./column-ops";
import { useTableHistory } from "./history";
import { createLoadMore } from "./load-more";
import type { ColumnOpsContext, DatabaseTablePhase, RowOpsContext, UseDatabaseTable } from "./models";
import { createRowBatchOps } from "./row-batch-ops";
import { useRowProjection } from "./row-projection";
import { createRowStructureOps } from "./row-structure-ops";
import { createRowWriteOps } from "./row-write-ops";
import { useRowState } from "./use-row-state";
import { applySnapshotState, useTableStream } from "./use-table-stream";
import { errorCodeOf } from "./utils";
import { viewOverSchema } from "./view-over-schema";
import type { BlockView } from "./view-over-schema";

/** Composes one grid's negotiated stream, mutations, and independent undo history. */
function useDatabaseTable(
  bridge: DatabaseBridge,
  tableId: string,
  filter?: DatabaseFilterPayload,
  sort?: DatabaseSortKey[]
): UseDatabaseTable {
  const [phase, setPhase] = useState<DatabaseTablePhase>("loading");
  const [table, setTable] = useState<BridgeTableDescription | null>(null);
  const { rows, rowsRef, setRows, pendingRow, pendingRowRef, setPendingRow } = useRowState();
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<BridgeErrorCode | null>(null);
  const errorRef = useRef(0);
  const resetHistoryRef = useRef<() => void>(() => undefined);
  const [capabilities, setCapabilities] = useState<readonly ProtocolCapability[]>([]);
  const [loadVersion, setLoadVersion] = useState(0);
  // The stale view's normalized stand (a column deleted outside the grid):
  // the grid renders / edits over it and the caller repairs the doc attrs.
  const [normalizedView, setNormalizedView] = useState<BlockView | undefined>(undefined);

  // The wire schema (the reference / number display the column ops'
  // patches and inverses read the current values from).
  const descriptionRef = useRef<TableDescription | null>(null);
  // The row revisions (the CAS's `expectedRevision` stand; the absent
  // revision stands the LWW default).
  const revisionsRef = useRef<Map<string, string>>(new Map());
  // The page's snapshot boundary (the `queryNextPage`'s `asOfSeq` + the
  // query fingerprint the continuation is bound to).
  const pageRef = useRef<{ asOfSeq: number; fingerprint: string }>({ asOfSeq: 0, fingerprint: "" });
  const capabilitiesRef = useRef<readonly ProtocolCapability[]>([]);
  capabilitiesRef.current = capabilities;
  // The load token: a snapshot read superseded by a newer one (the event
  // refetch, the retry, the identity change) drops its stale result
  // instead of standing it over the fresh state.
  const loadTokenRef = useRef(0);
  // The subscription's generation: a re-subscription (the rebaseline, the
  // identity change) invalidates the previous subscription's deliveries.
  const subGenRef = useRef(0);
  // The stream session's liveness: the fatal table's death stops the
  // session — a late write tail's refetch stands no cache resurrection
  // over the broken grid; the retry's fresh session revives it.
  const streamAliveRef = useRef(true);
  // The write session's generation: the death bumps it, so the dead
  // session's in-flight write tails stand dropped even after the retry's
  // revival (the liveness flag alone would admit their late receipts).
  const sessionGenRef = useRef(0);
  // Returning to the same table after a relink starts a new grid session.
  // Late writes belong to the session that sent them, not just its table ID.
  const identityRef = useRef({ bridge, tableId });
  if (identityRef.current.bridge !== bridge || identityRef.current.tableId !== tableId) {
    identityRef.current = { bridge, tableId };
  }
  const identity = identityRef.current;
  const sameIdentity = (): boolean => identityRef.current === identity;
  // The write tail's stand: the identity + the generation at the write's
  // start. The completion's check drops the superseded session's late
  // receipts (the relink's drop, the death's drop, the retry's revival):
  // no revision seeding, no undo entry, no error overwrite over them.
  const captureTail = () => {
    const generation = sessionGenRef.current;
    return () => sameIdentity() && streamAliveRef.current && sessionGenRef.current === generation;
  };
  const projection = useRowProjection(identity, pageRef, rows, pendingRow);

  const filterKey = filter === undefined ? "" : JSON.stringify(filter);
  const sortKey = sort === undefined ? "" : JSON.stringify(sort);
  // The wire query of a view (the block's `columnId` keys map to the
  // contract's `fieldId`; an empty sort stands the physical order).
  const wireQuery = (view: BlockView): { filter?: FilterInput; sort?: SortInput } => ({
    filter: view.filter,
    sort:
      view.sort === undefined || view.sort.length === 0
        ? undefined
        : view.sort.map((key) => ({ fieldId: key.columnId, direction: key.direction })),
  });

  const noteError = (operationError: unknown) => {
    const message = toBridgeError(operationError).message;
    errorRef.current++;
    setError(message);
    setErrorCode(errorCodeOf(operationError));
  };

  const clearError = () => {
    errorRef.current++;
    setError(null);
    setErrorCode(null);
  };

  const streamState = {
    pageRef,
    descriptionRef,
    revisionsRef,
    pendingRowRef,
    loadTokenRef,
    subGenRef,
    streamAliveRef,
    sessionGenRef,
    errorRef,
    setTable,
    setRows,
    setPendingRow,
    setNextCursor,
    setCapabilities,
    setError,
    setErrorCode,
    setPhase,
    setNormalizedView,
    rebaseRowStructure: projection.acceptSnapshot,
    resetRowStructure: projection.reset,
    resetHistory: () => resetHistoryRef.current(),
  };

  const hasCurrentTable = useTableStream({
    bridge,
    tableId,
    filter,
    sort,
    wireQuery,
    filterKey,
    sortKey,
    loadVersion,
    state: streamState,
    noteError,
  });

  const refresh = useCallback(
    (onApplied?: (snapshot: TableSnapshot) => void) => {
      // A stale closure's refetch (the write tail of a table the block
      // no longer shows) stands no load: its token bump would supersede
      // the fresh identity's bootstrap and leave the phase loading. The
      // dead session's tail (the late write over the fatal death) stands
      // no load either: the cleared cache stands cleared until the retry.
      if (!sameIdentity() || !streamAliveRef.current) return;
      void (async () => {
        const token = ++loadTokenRef.current;
        try {
          const snapshot = await bridge.snapshotTable(
            tableId,
            wireQuery(viewOverSchema({ filter, sort }, descriptionRef.current?.columns))
          );
          if (token !== loadTokenRef.current || !sameIdentity()) return;
          applySnapshotState(streamState, snapshot);
          onApplied?.(snapshot);
        } catch {
          // A refetch failure keeps the current state (the same stand as the
          // subscription's refetch).
        }
      })();
    },
    // The filter / the sort by their serialized keys (the store re-renders
    // with a fresh object reference only when the block's JSON changed).
    [identity, filterKey, sortKey]
  );

  const revisionOf = (rowId: string) => revisionsRef.current.get(rowId);
  // Without a negotiated CAS capability or a known revision, use LWW.
  const casOf = (rowId: string): { expectedRevision?: string } => {
    if (!capabilitiesRef.current.includes("cas")) return {};
    const revision = revisionOf(rowId);
    return revision === undefined ? {} : { expectedRevision: revision };
  };

  const history = useTableHistory({
    bridge,
    tableId,
    noteError,
    clearError,
    refresh: () => refresh(),
    clearPendingRow: () => setPendingRow(null),
  });

  resetHistoryRef.current = history.reset;
  const rowCtx: RowOpsContext = {
    bridge,
    tableId,
    rowsRef,
    pendingRowRef,
    revisionsRef,
    capabilitiesRef,
    setRows,
    setPendingRow,
    pushUndo: history.pushUndo,
    refresh,
    noteError,
    casOf,
    captureTail,
  };
  const rowWrite = createRowWriteOps(rowCtx);
  const rowBatch = createRowBatchOps(rowCtx);
  const rowStructure = createRowStructureOps({
    ...rowCtx,
    rowsRef: projection.visibleRowsRef,
    pendingRowRef: projection.visiblePendingRef,
    project: projection.apply,
  });

  const columnCtx: ColumnOpsContext = {
    bridge,
    tableId,
    descriptionRef,
    capabilitiesRef,
    pushUndo: history.pushUndo,
    noteError,
    captureTail,
  };
  const column = createColumnOps(columnCtx);

  const loadMore = createLoadMore({
    bridge,
    tableId,
    nextCursor,
    loadTokenRef,
    streamAliveRef,
    pageRef,
    revisionsRef,
    setRows,
    setNextCursor,
    noteError,
    refresh: () => refresh(),
  });

  const retry = useCallback(() => setLoadVersion((version) => version + 1), []);
  const dismissPendingRow = useCallback(
    (rowId?: string) => {
      setPendingRow((current) => {
        if (current === null || (rowId !== undefined && current.rowId !== rowId)) return current;
        return null;
      });
    },
    [setPendingRow]
  );

  return {
    phase: phase === "ready" && !hasCurrentTable ? "loading" : phase,
    // Never use a previous bridge's schema for catalog or reference reads.
    table: hasCurrentTable ? table : null,
    rows: projection.visibleRows,
    pendingRow: projection.visiblePending,
    dismissPendingRow,
    revisionOf,
    nextCursor,
    error,
    insertRow: rowWrite.insertRow,
    updateRow: rowWrite.updateRow,
    updateRows: rowBatch.updateRows,
    pasteRows: rowBatch.pasteRows,
    removeRow: rowStructure.removeRow,
    removeRows: rowStructure.removeRows,
    moveRow: rowStructure.moveRow,
    addColumn: column.addColumn,
    updateColumn: column.updateColumn,
    deleteColumn: column.deleteColumn,
    renameColumn: column.renameColumn,
    renameTable: column.renameTable,
    loadMore,
    retry,
    undo: history.undo,
    redo: history.redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    errorCode,
    capabilities,
    normalizedView,
  };
}

export { useDatabaseTable };
