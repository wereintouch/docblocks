/**
 * The database table hook's types: the loaded row, the load phase, the undo
 * stack entry (the operation's two directions), and the hook's public
 * result (the grid renderer + the consumer UI read from it). The result
 * carries the structured error's code + the negotiated protocol
 * capabilities the optional paths gate on (the row / column restore, the
 * CAS, the server sort).
 */
import type { Dispatch, SetStateAction } from "react";

import type { DatabaseFilterPayload, DatabaseRating, DatabaseSortKey } from "docblocks-core";

import type {
  BridgeColumn,
  BridgeErrorCode,
  BridgeTableDescription,
  DatabaseBridge,
  EnumOptionInput,
  FormulasExtension,
  ProtocolCapability,
  Revision,
  TableDescription,
  TableSnapshot,
} from "../bridge";
import type { InsertTracker } from "./insert-tracker";
import type { TableWrites } from "./mutation-recovery";
import type { RunReversible } from "./reversible-operation";

/** One loaded row: the row id (the pk value) + the cells + the row's
 *  system instants (the `created` / `updated` system columns' values;
 *  absent = the column is empty). */
interface DatabaseTableRow {
  rowId: string;
  cells: Record<string, unknown>;
  /** The computed column's errored cells (the `formulaV1`'s stand — the
   *  cell's value stands null, the error distinguishes it from the empty). */
  cellErrors?: Partial<Record<string, { code: string }>>;
  createdAt?: string;
  updatedAt?: string;
}

type DetailRow = Omit<DatabaseTableRow, "rowId"> & { id: string; revision: string };

type DatabaseTablePhase = "loading" | "ready" | "broken";

/** The undo stack entry: the operation's two directions — the forward
 * re-applies the change (the redo), the inverse restores the
 * pre-operation state (the undo). */
interface InverseOp {
  label: string;
  forward: () => Promise<void>;
  inverse: () => Promise<void>;
}

type UndoRecorder = (op: InverseOp, opBridge: DatabaseBridge, opTableId: string) => void;
type FinishHistoryBoundary = (committed: boolean) => void;

type RatingSettingsPatch = Partial<DatabaseRating>;
type ColumnSettingsPatch = Partial<Omit<BridgeColumn, "id" | "name" | "rating">> & { rating?: RatingSettingsPatch };

interface RatingSettingsInverse {
  values: RatingSettingsPatch;
  wasAbsent: boolean;
}

/** The public result of the hook (the grid renderer + the consumer UI read from it). */
interface UseDatabaseTable {
  phase: DatabaseTablePhase;
  /** The table description (the schema); null while loading / broken. */
  table: BridgeTableDescription | null;
  /** The loaded rows in the row order. */
  rows: DatabaseTableRow[];
  /** The latest inserted row while it stays outside the filtered page. */
  pendingRow: DatabaseTableRow | null;
  /** Ends the inserted row's temporary visibility outside the filtered page. */
  dismissPendingRow(rowId?: string): void;
  /** The row's live revision (the CAS's stand — the draft session's open
   *  pin reads it at the session's open). */
  revisionOf(rowId: string): Revision | undefined;
  /** The cursor of the next page; null = the last page is loaded. */
  nextCursor: string | null;
  /** The last operation error (the transient display); cleared on the next load. */
  error: string | null;
  /** The last operation's structured error code (null = no error, or the
   *  failure carried no machine code). */
  errorCode: BridgeErrorCode | null;
  /** The negotiated protocol capabilities (the optional paths' gate — the
   *  row / column restore, the CAS, the server sort stands). */
  capabilities: readonly ProtocolCapability[];
  /** The schema's live revision (the column / formula write's CAS pin —
   *  the envelope's field event advances it). */
  schemaRevision: string | null;
  /** The `formulaV1` extension's section (the formulas' surface — the
   *  registry / the preview / the saveFormula; null over the absent
   *  stand). */
  formulas: FormulasExtension | null;
  /** Creates an empty row. `options.beforeRowId` seats the row before the
   *  given row id (null = the table's tail); the default (absent) is the
   *  tail — the "+ Add row" button's stand. */
  insertRow(cells?: Record<string, unknown>, options?: { beforeRowId?: string | null }): Promise<string>;
  /** The row's write: the pinned revision (the cell's draft session's
   *  open stand) selects the compare-and-swap over it; its absence stands
   *  the live revision (the LWW's default). */
  updateRow(rowId: string, cells: Record<string, unknown>, expectedRevision?: Revision): Promise<void>;
  /** The batch update: ONE commit (the one bridge call + the one undo
   *  entry — the inverse restores every touched row over the one undo,
   *  so the multi-row clear stands back over a single undo press). */
  updateRows(updates: Array<{ rowId: string; cells: Record<string, unknown> }>): Promise<void>;
  /** The mixed paste: the visible rows' updates (from the active row down)
   *  + the overflow's creates — ONE `batchRows` (one transaction, one undo
   *  entry; the inverse = the updates' restore + the created rows'
   *  deletion). The updates stand the optimistic apply; the creates stand
   *  over the post-commit refresh. Returns the created rows' ids. */
  pasteRows(input: {
    updates: Array<{ rowId: string; cells: Record<string, unknown> }>;
    creates: Array<Record<string, unknown>>;
    /** The created rows' seat: the visible successor of the last updated
     *  row (null = the table's tail). */
    beforeRowId: string | null;
  }): Promise<string[]>;
  removeRow(rowId: string): Promise<void>;
  /** Removes known listed rows in one batch; unknown ids are skipped. One undo restores the batch when supported. */
  removeRows(rowIds: string[]): Promise<void>;
  /** Moves the row before `beforeRowId` (null = the table's tail). An
   *  unknown `rowId` (a peer's removed row, a stale page) is a no-op:
   *  the seat resolves against the page, and no matching row exists. */
  moveRow(rowId: string, beforeRowId: string | null): Promise<void>;
  /** Creates the column over the bridge → the bridge-assigned column id
   *  (the view state the caller appends to the block's `columnOrder`). */
  addColumn(column: BridgeColumn, enumOptions?: EnumOptionInput[], afterColumnId?: string): Promise<string>;
  updateColumn(columnId: string, patch: ColumnSettingsPatch): Promise<void>;
  deleteColumn(columnId: string): Promise<void>;
  renameColumn(columnId: string, name: string): Promise<void>;
  /** Renames the table (the bridge's attribute — every block over the
   *  tableId stands the new name over the table event). */
  renameTable(name: string): Promise<void>;
  /** Loads the next page (the `nextCursor` continuation). */
  loadMore(): Promise<void>;
  /** Reloads from the bridge (the broken-state retry). */
  retry(): void;
  /** The forward-only undo (the inverse operation via the bridge). */
  undo(): Promise<void>;
  /** The forward-only redo. */
  redo(): Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
  /** The stale view's normalized stand (a column deleted outside the grid /
   *  a changed operator catalog): the grid renders and edits over it, and
   *  the caller repairs the document's view attrs over it (`undefined` = no
   *  repair stands). */
  normalizedView?: {
    filter?: DatabaseFilterPayload;
    sort?: DatabaseSortKey[];
  };
}

/** A mutable ref cell (the React `useRef`'s stand — the structural type
 *  keeps the op factories decoupled from React). */
interface RefCell<T> {
  current: T;
}

interface RowRevision {
  revision: Revision;
  asOfSeq: number;
}

/** The row-write ops' shared stand: the live rows / the pending row / the
 *  CAS revisions (the refs the optimistic apply + the inverses read), the
 *  state setters (the optimistic apply), and the write's plumbing (the
 *  undo's push, the post-commit refetch, the error's note, the CAS's
 *  stand). */
interface RowOpsContext {
  writes: TableWrites;
  inserts: InsertTracker;
  pageRef: RefCell<{ asOfSeq: number; fingerprint: string }>;
  bridge: DatabaseBridge;
  tableId: string;
  rowsRef: RefCell<DatabaseTableRow[]>;
  pendingRowRef: RefCell<DatabaseTableRow | null>;
  revisionsRef: RefCell<Map<string, RowRevision>>;
  /** The negotiated protocol capabilities (the row-restore gate). */
  capabilitiesRef: RefCell<readonly ProtocolCapability[]>;
  setRows: Dispatch<SetStateAction<DatabaseTableRow[]>>;
  setPendingRow: Dispatch<SetStateAction<DatabaseTableRow | null>>;
  pushUndo: UndoRecorder;
  refresh: (onApplied?: (snapshot: TableSnapshot) => void) => void;
  noteError: (operationError: unknown) => void;
  casOf: (rowId: string) => { expectedRevision?: string };
  /** The session's stand over the in-flight write's tail: captured at the
   *  write's start, the completion's check stands the relink's drop (the
   *  previous table's late completion), the fatal death's drop (the dead
   *  session's receipt resurrects no cleared cache, seeds no revision, no
   *  undo entry) and the retry's revival (the generation past the death
   *  stands the dead session's late receipt out over the fresh session). */
  captureTail: () => TailCheck;
}

/** The captured write tail's check: true while the write's own session
 *  (the identity + the generation at the start) still stands its tail. */
type TailCheck = () => boolean;

/** The column-write ops' shared stand: the wire schema (the spec / patch
 *  read the current values from) + the capability gate + the write's
 *  plumbing. */
interface ColumnOpsContext {
  writes: TableWrites;
  bridge: DatabaseBridge;
  tableId: string;
  descriptionRef: RefCell<TableDescription | null>;
  capabilitiesRef: RefCell<readonly ProtocolCapability[]>;
  pushUndo: UndoRecorder;
  beginHistoryBoundary: () => FinishHistoryBoundary | undefined;
  /** The runner for an editable projection with negotiated reversible history. */
  reversible?: RunReversible;
  noteError: (operationError: unknown) => void;
  /** The session's stand over the in-flight write's tail (the same stand
   *  as the row ops': the relink's drop, the death's drop, the retry's
   *  revival). */
  captureTail: () => TailCheck;
}

export type {
  ColumnOpsContext,
  ColumnSettingsPatch,
  DatabaseTableRow,
  DatabaseTablePhase,
  DetailRow,
  FinishHistoryBoundary,
  InverseOp,
  RatingSettingsInverse,
  RatingSettingsPatch,
  RefCell,
  RowOpsContext,
  RowRevision,
  TailCheck,
  UndoRecorder,
  UseDatabaseTable,
};
