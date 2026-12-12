import { useCallback, useMemo, useRef, useState } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import { useDocblocksI18n } from "../../i18n";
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
import { getDatabaseExtension, toBridgeError } from "../bridge";
import { createColumnOps } from "./column-ops";
import { useTableHistory } from "./history";
import { createLoadMore } from "./load-more";
import type { DatabaseTablePhase, RowOpsContext, RowRevision, UseDatabaseTable } from "./models";
import { createRowBatchOps } from "./row-batch-ops";
import { useRowProjection } from "./row-projection";
import { createRowStructureOps } from "./row-structure-ops";
import { createRowWriteOps } from "./row-write-ops";
import { useRowState } from "./use-row-state";
import { useTableRefresh } from "./use-table-refresh";
import { useTableStream } from "./use-table-stream";
import { errorCodeOf } from "./utils";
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
  const readFailureRef = useRef<{ version: number; cursor: string | null } | null>(null);
  const controls = useRef<{
    die: (error: unknown) => void;
    reset: (preserveSession?: boolean) => void;
    deferRefresh: (onApplied?: (snapshot: TableSnapshot) => void) => boolean;
  } | null>(null);
  const resetHistoryRef = useRef<() => void>(() => undefined);
  const [capabilities, setCapabilities] = useState<readonly ProtocolCapability[]>([]);
  const [loadVersion, setLoadVersion] = useState(0);
  const [normalizedView, setNormalizedView] = useState<BlockView | undefined>(undefined);

  const descriptionRef = useRef<TableDescription | null>(null);
  // The `formulaV1` extension's section (the bridge's formulas surface
  // over the negotiated capability; null = the stand is absent).
  const formulas = useMemo(
    () => getDatabaseExtension(bridge.extensions, new Set(capabilities), "formulas") ?? null,
    [bridge, capabilities]
  );
  const revisionsRef = useRef<Map<string, RowRevision>>(new Map());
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
  const captureTail = () => {
    const generation = sessionGenRef.current;
    return () => sameIdentity() && streamAliveRef.current && sessionGenRef.current === generation;
  };
  const projection = useRowProjection(identity, pageRef, rows, pendingRow);

  const filterKey = filter === undefined ? "" : JSON.stringify(filter);
  const sortKey = sort === undefined ? "" : JSON.stringify(sort);
  const viewRef = useRef({ filterKey, sortKey });
  if (viewRef.current.filterKey !== filterKey || viewRef.current.sortKey !== sortKey) {
    viewRef.current = { filterKey, sortKey };
  }
  const view = viewRef.current;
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
    readFailureRef,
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
    controls,
  });

  const refresh = useTableRefresh({
    bridge,
    tableId,
    filter,
    sort,
    wireQuery,
    identity,
    filterKey,
    sortKey,
    isCurrent: () => sameIdentity() && viewRef.current === view,
    state: streamState,
    controls,
    noteError,
  });

  const revisionOf = (rowId: string) => revisionsRef.current.get(rowId)?.revision;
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
  // Capture the history boundary when a write starts, not when the grid renders.
  const rowContext = (): RowOpsContext => ({
    bridge,
    tableId,
    rowsRef,
    pendingRowRef,
    revisionsRef,
    capabilitiesRef,
    setRows,
    setPendingRow,
    pushUndo: history.captureUndoRecorder(),
    refresh,
    noteError,
    casOf,
    captureTail,
  });
  const rowWrite = () => createRowWriteOps(rowContext());
  const i18n = useDocblocksI18n();
  const rowBatch = () => createRowBatchOps(rowContext(), () => i18n.t("database:state.mixedPasteUnavailable"));
  const rowStructure = () =>
    createRowStructureOps({
      ...rowContext(),
      rowsRef: projection.visibleRowsRef,
      pendingRowRef: projection.visiblePendingRef,
      project: projection.apply,
    });

  const column = () =>
    createColumnOps({
      bridge,
      tableId,
      descriptionRef,
      capabilitiesRef,
      pushUndo: history.captureUndoRecorder(),
      beginHistoryBoundary: history.beginHistoryBoundary,
      noteError,
      captureTail,
    });

  const loadMore = createLoadMore({
    bridge,
    tableId,
    nextCursor,
    loadTokenRef,
    captureTail,
    pageRef,
    revisionsRef,
    setRows,
    setNextCursor,
    noteError,
    die: (error) => controls.current?.die(error),
    reset: () => controls.current?.reset(true),
    readFailureRef,
    errorRef,
    setError,
    setErrorCode,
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
    insertRow: (...args) => rowWrite().insertRow(...args),
    updateRow: (...args) => rowWrite().updateRow(...args),
    updateRows: (...args) => rowBatch().updateRows(...args),
    pasteRows: (...args) => rowBatch().pasteRows(...args),
    removeRow: (...args) => rowStructure().removeRow(...args),
    removeRows: (...args) => rowStructure().removeRows(...args),
    moveRow: (...args) => rowStructure().moveRow(...args),
    addColumn: (...args) => column().addColumn(...args),
    updateColumn: (...args) => column().updateColumn(...args),
    deleteColumn: (...args) => column().deleteColumn(...args),
    renameColumn: (...args) => column().renameColumn(...args),
    renameTable: (...args) => column().renameTable(...args),
    loadMore,
    retry,
    undo: history.undo,
    redo: history.redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    errorCode,
    capabilities,
    formulas,
    // The schema's live revision (read over the ref at the render — the
    // schema change stands the `table` state's re-render behind it).
    schemaRevision: descriptionRef.current?.schemaRevision ?? null,
    normalizedView,
  };
}

export { useDatabaseTable };
