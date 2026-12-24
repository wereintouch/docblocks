import { useCallback, useRef, useState } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import { useDocblocksI18n } from "../../i18n";
import type { DatabaseBridge, DatabaseProjection, ProtocolCapability, TableDescription } from "../bridge";
import { getDatabaseExtension } from "../bridge";
import { createColumnOps } from "./column-ops";
import type { CatalogApproval } from "./column-ops";
import { useTableHistory } from "./history";
import { createInsertTracker } from "./insert-tracker";
import { createLoadMore } from "./load-more";
import type { DatabaseTablePhase, RowOpsContext, RowRevision, UseDatabaseTable } from "./models";
import { tableWrites, terminalCode } from "./mutation-recovery";
import { createRowBatchOps } from "./row-batch-ops";
import { rowCas } from "./row-cas";
import { useRowProjection } from "./row-projection";
import { createRowStructureOps } from "./row-structure-ops";
import { boardRowWrites, createRowWriteOps } from "./row-write-ops";
import type { GridSchemaSnapshot, TableStreamContext } from "./table-stream-state";
import { useBoardSession } from "./use-board-session";
import { useDismissPendingRow } from "./use-dismiss-pending-row";
import { useReversibleEdits } from "./use-reversible-edits";
import { useRowState } from "./use-row-state";
import { useTableError } from "./use-table-error";
import { useTableRefresh } from "./use-table-refresh";
import { useTableScope } from "./use-table-scope";
import { useTableStream } from "./use-table-stream";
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
  const { error, setError, errorCode, setErrorCode, errorRef, noteError, clearError } = useTableError();
  const readFailureRef = useRef<{ version: number; cursor: string | null } | null>(null);
  const controls = useRef<TableStreamContext["controls"]["current"]>(null);
  const resetHistoryRef = useRef<() => void>(() => undefined);
  const [capabilities, setCapabilities] = useState<readonly ProtocolCapability[]>([]);
  const boardSession = useBoardSession(
    bridge,
    identity,
    !!expectedProjection && phase === "ready",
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
    bumpBoardVersion: boardSession.bumpBoardVersion,
    noteBoardHead: boardSession.noteBoardHead,
    setError,
    setErrorCode,
    setPhase,
    setNormalizedView,
    rebaseRowStructure: projection.acceptSnapshot,
    resetRowStructure: projection.reset,
    resetHistory: () => resetHistoryRef.current(),
  };

  const { hasCurrentTable, refreshing } = useTableStream({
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

  const refreshTable = useTableRefresh({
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

  const refresh: RowOpsContext["refresh"] = (onApplied) => {
    if (!readiness.rebaselining) refreshTable(onApplied);
  };
  const noteWriteError = (failure: unknown) => {
    if (!sameIdentity() || !readiness.mounted) return;
    if (terminalCode(failure) && !readiness.rebaselining) {
      // Invalidate older receipts and undo entries before accepting another edit.
      readiness.rebaselining = true;
      controls.current?.reset();
    }
    noteError(failure);
  };
  const { revisionOf, casOf } = rowCas(revisionsRef, capabilitiesRef);
  const history = useTableHistory({
    enabled: !!extension,
    bridge,
    tableId,
    noteError: noteWriteError,
    blocked: () => readiness.rebaselining,
    clearError,
    refresh: () => refresh(),
    clearPendingRow: () => setPendingRow(null),
  });

  resetHistoryRef.current = history.reset;
  const reversible = useReversibleEdits({ bridge, tableId, history, extension, refresh, noteError: noteWriteError });
  const i18n = useDocblocksI18n();
  const writes = tableWrites(bridge, readiness, (code) =>
    i18n.t(code === "idempotency_expired" ? "database:history.stale" : "database:history.unknown")
  );
  const rowContext = (): RowOpsContext => ({
    writes,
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
    noteError: noteWriteError,
    casOf,
    captureTail,
  });
  const rowWrite = () => createRowWriteOps(rowContext());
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
      writes,
      reversible: reversible.run,
      bridge,
      tableId,
      descriptionRef,
      capabilitiesRef,
      pushUndo: history.captureUndoRecorder(),
      beginHistoryBoundary: history.beginHistoryBoundary,
      noteError: noteWriteError,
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
  const cards = boardRowWrites(rowWrite, history.edit);
  return { data, cards, refreshing, captureTail, bridge, reversible, views, viewVersion, ...boardSession, recovery };
}

export { useDatabaseTable, useDatabaseTableSession };
