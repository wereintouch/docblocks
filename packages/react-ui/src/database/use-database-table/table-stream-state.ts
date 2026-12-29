/**
 * The stream's state surface: the shared state (the refs + the setters)
 * the bootstrap and the live subscription operate over, and the snapshot
 * apply — the single stand that stands the page state up over a snapshot
 * (the bootstrap's, the refetch's), preserving a pending row's revision
 * while its row is invisible and optionally clearing the error (the
 * full-load stand).
 */
import type { Dispatch, SetStateAction } from "react";

import { deepEqual } from "../../state";
import type {
  BridgeErrorCode,
  BridgeTableDescription,
  DatabaseBridge,
  DatabaseProjection,
  FilterInput,
  ProtocolCapability,
  SortInput,
  TableDescription,
  TableSnapshot,
} from "../bridge";
import type { InsertTracker } from "./insert-tracker";
import type { DatabaseTablePhase, DatabaseTableRow, RefCell, RowRevision } from "./models";
import type { TableReadiness } from "./use-table-scope";
import { descriptionToGrid, rowOfWire } from "./utils";
import type { BlockView } from "./view-over-schema";

interface GridSchemaSnapshot {
  table: BridgeTableDescription;
  schemaRevision: string;
}

interface TableStreamContext extends BlockView {
  bridge: DatabaseBridge;
  tableId: string;
  wireQuery: (view: BlockView) => { filter?: FilterInput; sort?: SortInput };
  queryKey: string;
  loadVersion: number;
  state: TableStreamState;
  noteError: (operationError: unknown) => void;
  controls: RefCell<{
    die: (error: unknown) => void;
    reset: (preserveSession?: boolean) => void;
    deferRefresh: (onApplied?: (snapshot: TableSnapshot) => void) => boolean;
  } | null>;
}

interface TableStreamState {
  inserts: InsertTracker;
  namedViews: boolean;
  expectedProjection?: DatabaseProjection;
  readiness: TableReadiness;
  pageRef: RefCell<{ asOfSeq: number; fingerprint: string }>;
  descriptionRef: RefCell<TableDescription | null>;
  revisionsRef: RefCell<Map<string, RowRevision>>;
  pendingRowRef: RefCell<DatabaseTableRow | null>;
  loadTokenRef: RefCell<number>;
  subGenRef: RefCell<number>;
  /** The session's liveness (the fatal death stops it, the retry revives it). */
  streamAliveRef: RefCell<boolean>;
  /** The write session's generation: the death bumps it past the dead
   *  session's late write tails; the retry's revival keeps the bumped
   *  generation — the old receipt stands dropped over the fresh session.
   *  The reset's rebaseline bumps it too (the pre-reset write tails' stand
   *  is dropped over the re-snapshot's gap). */
  sessionGenRef: RefCell<number>;
  /** The error's mirror (the state's stand): the refetch's read-failure's
   *  drop reads it — the fresh read's success clears only its own
   *  failure's note, never the write's. */
  errorRef: RefCell<number>;
  readFailureRef: RefCell<{ version: number; cursor: string | null } | null>;
  setSummarySnapshot?: (snapshot: TableSnapshot | null | undefined) => void;
  setTable: Dispatch<SetStateAction<GridSchemaSnapshot | null>>;
  setRows: Dispatch<SetStateAction<DatabaseTableRow[]>>;
  setPendingRow: Dispatch<SetStateAction<DatabaseTableRow | null>>;
  setNextCursor: (cursor: string | null) => void;
  setCapabilities: (capabilities: readonly ProtocolCapability[]) => void;
  bumpViewVersion: () => void;
  bumpBoardVersion: () => void;
  noteBoardHead: (seq: number, force?: boolean) => void;
  setError: (error: string | null) => void;
  setErrorCode: (code: BridgeErrorCode | null) => void;
  setPhase: (phase: DatabaseTablePhase) => void;
  rebaseRowStructure: (asOfSeq: number) => void;
  resetRowStructure: () => void;
  resetHistory: () => void;
  /** The stale view's normalized stand (the caller repairs the document's
   *  view attrs over it; `undefined` clears the report). */
  setNormalizedView: (view: BlockView | undefined) => void;
}

/** The snapshot state's apply (`clearError` = the full-load stand). */
function applySnapshotState(
  state: TableStreamState,
  snapshot: TableSnapshot,
  clearError = false,
  forceBoard = false
): void {
  const { pageRef, descriptionRef, revisionsRef, pendingRowRef } = state;
  const { setTable, setRows, setPendingRow, setNextCursor, setError, setErrorCode, setPhase } = state;
  pageRef.current = { asOfSeq: snapshot.page.asOfSeq, fingerprint: snapshot.page.queryFingerprint };
  descriptionRef.current = {
    table: { ...snapshot.table },
    columns: snapshot.columns.map((column) => ({ ...column })),
    schemaRevision: snapshot.schemaRevision,
  };
  const { rows, asOfSeq } = snapshot.page;
  const known = revisionsRef.current;
  const revisions = new Map<string, RowRevision>();
  for (const row of rows) {
    const cached = known.get(row.id);
    revisions.set(
      row.id,
      cached !== undefined && cached.asOfSeq > asOfSeq ? cached : { revision: row.revision, asOfSeq }
    );
  }
  const pendingId = pendingRowRef.current?.rowId;
  for (const [rowId, cached] of known) {
    // The snapshot cannot supersede a later receipt or a pending row it does not contain.
    if (!revisions.has(rowId) && (cached.asOfSeq > asOfSeq || rowId === pendingId)) {
      revisions.set(rowId, cached);
    }
  }
  revisionsRef.current = revisions;
  const schema = {
    table: descriptionToGrid(snapshot, state.expectedProjection ? snapshot.page.semantics : undefined),
    schemaRevision: snapshot.schemaRevision,
  };
  // Row-only snapshots must not invalidate every column, picker and header.
  setTable((previous) => (deepEqual(previous, schema) ? previous : schema));
  state.setSummarySnapshot?.(snapshot);
  setRows(rows.map((row) => rowOfWire(row)));
  state.rebaseRowStructure(asOfSeq);
  setPendingRow((current) => (current !== null && rows.some((row) => row.id === current.rowId) ? null : current));
  setNextCursor(snapshot.page.nextCursor);
  if (clearError) {
    state.errorRef.current++;
    setError(null);
    setErrorCode(null);
  }
  state.noteBoardHead(asOfSeq, forceBoard);
  state.readiness.rebaselining = false;
  setPhase("ready");
}

export { applySnapshotState };
export type { GridSchemaSnapshot, TableStreamContext, TableStreamState };
