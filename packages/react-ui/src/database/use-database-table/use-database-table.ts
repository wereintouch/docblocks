import { useCallback, useRef, useState } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import { useDocblocksI18n } from "../../i18n";
import type {
  BridgeErrorCode,
  DatabaseBridge,
  DatabaseProjection,
  ProtocolCapability,
  TableDescription,
  TableSnapshot,
} from "../bridge";
import { getDatabaseExtension, toBridgeError } from "../bridge";
import { createColumnOps } from "./column-ops";
import type { CatalogApproval } from "./column-ops";
import { useTableHistory } from "./history";
import { createInsertTracker } from "./insert-tracker";
import { createLoadMore } from "./load-more";
import type { DatabaseTablePhase, RowOpsContext, RowRevision, UseDatabaseTable } from "./models";
import { createRowBatchOps } from "./row-batch-ops";
import { rowCas } from "./row-cas";
import { useRowProjection } from "./row-projection";
import { createRowStructureOps } from "./row-structure-ops";
import { createRowWriteOps } from "./row-write-ops";
import type { GridSchemaSnapshot } from "./table-stream-state";
import { useBoardSession } from "./use-board-session";
import { useDismissPendingRow } from "./use-dismiss-pending-row";
import { useReversibleEdits } from "./use-reversible-edits";
import { useRowState } from "./use-row-state";
import { useTableRefresh } from "./use-table-refresh";
import { useTableScope } from "./use-table-scope";
import { useTableStream } from "./use-table-stream";
import { errorCodeOf } from "./utils";
import { type BlockView, wireQuery } from "./view-over-schema";

/** Composes one grid's negotiated stream, mutations, and independent undo history. */
function useDatabaseTable(
  bridge: DatabaseBridge,
  tableId: string,
  filter?: DatabaseFilterPayload,
  sort?: DatabaseSortKey[]
): UseDatabaseTable {
  return useDatabaseTableSession(bridge, tableId, filter, sort).data;
}

function useDatabaseTableSession(
  source: DatabaseBridge,
  tableId: string,
  filter?: DatabaseFilterPayload,
  sort?: DatabaseSortKey[],
  expectedProjection?: DatabaseProjection,
  canEdit = false,
  namedViews = false
) {
  const scope = useTableScope(source, tableId, expectedProjection);
  const { bridge, identity, sameIdentity, captureTail, sessionGenRef, streamAliveRef, readiness } = scope;
  const [phase, setPhase] = useState<DatabaseTablePhase>("loading");
  const [schema, setTable] = useState<GridSchemaSnapshot | null>(null);
  const { rows, rowsRef, setRows, pendingRow, pendingRowRef, setPendingRow } = useRowState();
  const [inserts] = useState(createInsertTracker);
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
  const { board, boardVersion, bumpBoardVersion, noteBoardHead, revokeBoard } = useBoardSession(
    bridge,
    identity,
    !!expectedProjection && readiness.confirmed,
    capabilities,
    controls
  );
  const [viewVersion, setViewVersion] = useState(0);
  const [loadVersion, setLoadVersion] = useState(0);
  const [normalizedView, setNormalizedView] = useState<BlockView | undefined>(undefined);
  const descriptionRef = useRef<TableDescription | null>(null);
  const negotiated = new Set(capabilities);
  const enabled = !!expectedProjection && canEdit;
  const views = expectedProjection ? (getDatabaseExtension(bridge.extensions, negotiated, "views") ?? null) : null;
  const formulas = enabled ? (getDatabaseExtension(bridge.extensions, negotiated, "formulas") ?? null) : null;
  const extension = enabled ? getDatabaseExtension(bridge.extensions, negotiated, "history") : undefined;
  const revisionsRef = useRef<Map<string, RowRevision>>(new Map());
  // Continuation cursors belong to one snapshot and query.
  const pageRef = useRef<{ asOfSeq: number; fingerprint: string }>({ asOfSeq: 0, fingerprint: "" });
  const capabilitiesRef = useRef<readonly ProtocolCapability[]>([]);
  capabilitiesRef.current = capabilities;
  const loadTokenRef = useRef(0);
  const subGenRef = useRef(0);
  const projection = useRowProjection(identity, pageRef, rows, pendingRow);

  const filterKey = filter === undefined ? "" : JSON.stringify(filter);
  const sortKey = sort === undefined ? "" : JSON.stringify(sort);
  const viewRef = useRef({ filterKey, sortKey });
  if (viewRef.current.filterKey !== filterKey || viewRef.current.sortKey !== sortKey) {
    viewRef.current = { filterKey, sortKey };
  }
  const view = viewRef.current;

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
    namedViews,
    expectedProjection,
    readiness,
    inserts,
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
    bumpViewVersion: () => setViewVersion((version) => version + 1),
    bumpBoardVersion,
    noteBoardHead,
    setError,
    setErrorCode,
    setPhase,
    setNormalizedView,
    rebaseRowStructure: projection.acceptSnapshot,
    resetRowStructure: projection.reset,
    resetHistory: () => resetHistoryRef.current(),
  };

  const hasCurrentTable = useTableStream({
    bridge: source,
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
    bridge: source,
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

  const { revisionOf, casOf } = rowCas(revisionsRef, capabilitiesRef);
  const history = useTableHistory({
    enabled: !!extension,
    bridge,
    tableId,
    noteError,
    clearError,
    refresh: () => refresh(),
    clearPendingRow: () => setPendingRow(null),
  });

  resetHistoryRef.current = history.reset;
  const reversible = useReversibleEdits({ bridge, tableId, history, extension, refresh, noteError });
  // Capture the history boundary when a write starts, not when the grid renders.
  const rowContext = (): RowOpsContext => ({
    bridge,
    tableId,
    inserts,
    pageRef,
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
      reversible: reversible.run,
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
  const dismissPendingRow = useDismissPendingRow(setPendingRow);

  const data: UseDatabaseTable = {
    phase: phase === "ready" && !hasCurrentTable ? "loading" : phase,
    // Never use a previous bridge's schema for catalog or reference reads.
    table: hasCurrentTable ? (schema?.table ?? null) : null,
    rows: projection.visibleRows,
    pendingRow: projection.visiblePending,
    dismissPendingRow,
    revisionOf,
    nextCursor,
    error,
    insertRow: (...args) => history.edit(() => rowWrite().insertRow(...args)),
    updateRow: (...args) => history.edit(() => rowWrite().updateRow(...args)),
    updateRows: (...args) => history.edit(() => rowBatch().updateRows(...args)),
    pasteRows: (...args) => history.edit(() => rowBatch().pasteRows(...args)),
    removeRow: (...args) => history.edit(() => rowStructure().removeRow(...args)),
    removeRows: (...args) => history.edit(() => rowStructure().removeRows(...args)),
    moveRow: (...args) => history.edit(() => rowStructure().moveRow(...args)),
    addColumn: (...args) => history.edit(() => column().addColumn(...args)),
    updateColumn: (...args) => history.edit(() => column().updateColumn(...args)),
    deleteColumn: (...args) => history.edit(() => column().deleteColumn(...args)),
    renameColumn: (id, name, approval?: CatalogApproval) => {
      const rename = () => column().renameColumn(id, name, approval);
      return descriptionRef.current?.columns.some((c) => c.id === id && c.formula) ? rename() : history.edit(rename);
    },
    renameTable: (...args) => history.edit(() => column().renameTable(...args)),
    loadMore,
    retry,
    undo: history.undo,
    redo: history.redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    errorCode,
    capabilities,
    formulas,
    schemaRevision: hasCurrentTable ? (schema?.schemaRevision ?? null) : null,
    normalizedView,
  };
  const recovery = readiness.recovery;
  return { data, captureTail, bridge, reversible, views, viewVersion, board, boardVersion, revokeBoard, recovery };
}

export { useDatabaseTable, useDatabaseTableSession };
