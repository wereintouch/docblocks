/**
 * The database block types. The rows are DATA, not blocks — a flat cell
 * map plus an explicit row order (field-level CRDT merge, no block
 * machinery per row). Two forms: the inline form (the rows and the
 * schema stand in the document) and the external form (the `tableId`
 * reference — the rows and the schema live in the consumer's relational
 * database, and the block holds only the reference).
 */
import type { DATABASE_CELL_TYPES, DATABASE_RATING_STYLES, DATABASE_SUMMARY_OPS } from "./constants";

/** The cell value contract of a database column. */
type DatabaseCellType = (typeof DATABASE_CELL_TYPES)[number];

/** Display settings for a rating column and its inclusive upper bound. */
interface DatabaseRating {
  style: (typeof DATABASE_RATING_STYLES)[number];
  /** Six-digit hex color (#RRGGBB). */
  color: string;
  /** Maximum cell rating, an integer from 1 to 100. */
  max: number;
}

/** A database column; cell values in `rows` are keyed by its `id`. */
interface DatabaseColumn {
  /** Column id (the cell key); unique within the columns. */
  id: string;
  /** Display name. */
  name: string;
  /** The cell value contract. */
  type: DatabaseCellType;
  /** Option values; `select` / `multi-select` only (required for them). */
  options?: string[];
  /** Rating settings; only for `rating` columns. Absent settings use the defaults. */
  rating?: DatabaseRating;
}

/** A value per column type. A `user` cell stores an opaque user mention ID. */
type DatabaseCellValue = string | number | boolean | string[];

/** A single filter condition (the column id, the operator, the value). */
interface DatabaseFilterCondition {
  /** The column id the condition applies to. */
  columnId: string;
  /** The operator name (the consumer's catalog or the package default). */
  op: string;
  /** The JSON value; absent for the empty / not-empty operators. */
  value?: unknown;
}

/** The recursive and/or filter payload (the `filter` attr of the
 *  database's external form; the recursion depth is bounded by the UI). */
interface DatabaseFilterPayload {
  logic: "and" | "or";
  conditions: DatabaseFilterCondition[];
  /** The nested groups (the recursion); absent or null = none. */
  groups?: DatabaseFilterPayload[] | null;
}

/** One sort key of the external form's view state: the column and the
 *  direction; the keys' order is the priority (the first key is primary). */
interface DatabaseSortKey {
  /** The column id the key sorts by. */
  columnId: string;
  direction: "asc" | "desc";
}

/** The summary operation for a column in a database view. */
interface DatabaseSummary {
  columnId: string;
  op: (typeof DATABASE_SUMMARY_OPS)[number];
}

/** A saved view (a per-block snapshot of the filter, sort, summaries, and column display state). */
interface DatabaseSavedView {
  /** The view id (local to the block). */
  id: string;
  name: string;
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
  summaries?: DatabaseSummary[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  /** The data-row height preset (absent = "normal"). */
  rowHeight?: "normal" | "medium" | "large";
  /** The frozen column ids in their pinned order (the sticky left group). */
  frozenColumns?: string[];
}

interface DatabaseAttrs {
  /** The columns; a cell key references a column id. The inline form
   *  only — the external form (the `tableId` reference) carries no
   *  schema: the columns live in the consumer's relational table. */
  columns?: DatabaseColumn[];
  /** The external table reference (the external form): the rows and the
   *  schema live in the consumer's relational database, and the block
   *  holds only this reference. Mutually exclusive with `columns`. */
  tableId?: string;
  /** The block's display name (the external-form view state): the grid's
   *  title line; absent or empty = the bridge's table name stands. */
  name?: string;
  /** The row filter (the external-form view state): the recursive and/or
   *  payload; the structure is checked by the validator's database
   *  branch. */
  filter?: DatabaseFilterPayload;
  /** The row sort (the external-form view state): the ordered sort keys —
   *  the first key is the primary one; absent or empty = the server's
   *  physical order. The structure is checked by the validator's database
   *  branch. */
  sort?: DatabaseSortKey[];
  /** Optional per-column summary operations for the current view. */
  summaries?: DatabaseSummary[];
  /** The column display order (the column ids; absent = the schema's
   *  order). */
  columnOrder?: string[];
  /** The hidden column ids. */
  hiddenColumns?: string[];
  /** The per-visible-column widths in px (the external-form view state):
   *  entry i stands the i-th visible column; an absent entry takes the
   *  reader's default width. The widths are positional over the visible
   *  sequence (the column-order / hidden-column changes re-base them). */
  columnWidths?: number[];
  /** The header row's height in px (the external-form view state; absent =
   *  the auto height). The auto height is the floor: the header's content
   *  (the column names over the wrapped cells) never renders clipped. */
  headerHeight?: number;
  /** The block's height in px (the external-form view state; absent = the
   *  auto height). The data level checks the positivity only — the auto
   *  height is the rendering stand, not a stored bound. */
  height?: number;
  /** The data-row height preset (the external-form view state; absent =
   *  "normal" — the one-line track). The medium / large presets wrap the
   *  text cells over two / four lines; an unknown value falls back to the
   *  normal preset at render time. */
  rowHeight?: "normal" | "medium" | "large";
  /** The frozen column ids in their pinned order (the external-form view
   *  state): the sticky left group's order is the pin order — a newly
   *  frozen column lands at the end of the list (right of the already
   *  frozen ones). Unknown / dangling ids drop at read time. */
  frozenColumns?: string[];
  /** The saved views (the per-block instance). */
  views?: DatabaseSavedView[];
  /** The current view type (the v1 set; an unknown value falls back to
   *  `table` at render time). */
  viewType?: "table" | "kanban" | "calendar";
  viewSource?: "block" | "common";
  boardGroupColumnId?: string;
  boardTitleColumnId?: string;
  boardFieldIds?: string[];
  boardDetailFieldIds?: string[];
  boardLaneOrder?: (string | null)[];
  boardHiddenLanes?: (string | null)[];
  /** Nesting depth in the page sequence (default 0). */
  indent?: number;
}

interface DatabaseBlock {
  type: "database";
  attrs: DatabaseAttrs;
  /** Row id -> column id -> cell value; an absent key is an unset cell. */
  rows: Record<string, Record<string, DatabaseCellValue>>;
  /** The row order; the set of ids equals the rows' key set. */
  rowOrder: string[];
}

export type {
  DatabaseAttrs,
  DatabaseBlock,
  DatabaseCellType,
  DatabaseCellValue,
  DatabaseColumn,
  DatabaseFilterCondition,
  DatabaseFilterPayload,
  DatabaseRating,
  DatabaseSavedView,
  DatabaseSortKey,
  DatabaseSummary,
};
