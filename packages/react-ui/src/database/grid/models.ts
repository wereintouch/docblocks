/** The database grid's session + draft types: the add-column type catalog
 *  entry, the add-column form draft, the enum option draft, the column
 *  drag / resize sessions, and the grid's component props (the table's /
 *  the body's). */
import type {
  ClipboardEvent,
  ComponentType,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";

import type { BlockId, DatabaseAttrs, DatabaseFilterPayload, DatabaseRating, DatabaseSortKey } from "docblocks-core";

import type { CardWrites } from "../board/use-row-details";
import type { BridgeColumn, DatabaseBridge, DatabaseProjection, DatabaseTableGrants } from "../bridge";
import type { useDatabaseTable } from "../use-database-table";
import type { DatabaseTableRow } from "../use-database-table/models";
import type { DatabaseRowHeight } from "./row-height";
import type { useColumnForm } from "./use-column-form";
import type { RefTableDataMap } from "./use-ref-tables";

/** An add-column menu entry supplies the type and initial form settings. */
interface AddColumnTypeEntry {
  /** The stable entry key (the `data-column-entry` attribute). */
  key: string;
  type: string;
  /** The menu label and form-name prefill's i18n key (the `database` namespace's `columnTypes.*`). */
  labelKey: string;
  /** The number's display-attributes block (the integer / the decimal).
   *  The integer stands the `decimals: 0` stand (the field stands none),
   *  the decimal stands the decimals field. */
  numberKind?: "integer" | "decimal";
  /** The relation declaration (the enum's dict table / the row's linked
   *  table — the column's `refKind` / `refTableId` data). */
  refKind?: "enum" | "row";
  refMany?: boolean;
}
type RatingSettingsDraft = Omit<DatabaseRating, "max"> & { max: string };

/** The add-column form draft includes the name and type-specific settings. */
interface AddColumnFormDraft {
  key: string;
  type: string;
  name: string;
  numberKind?: "integer" | "decimal";
  decimals: number;
  thousands: boolean;
  prefix: string;
  suffix: string;
  allowNegative: boolean;
  rating?: RatingSettingsDraft;
  /** Open-time values used to identify edits in the rating form. */
  ratingAtOpen?: { name: string; settings: DatabaseRating };
  refKind?: "enum" | "row";
  refMany?: boolean;
  /** The ref pick ("" = none, the `NEW_TABLE_PICK` stand, or a table id). */
  refPick: string;
  refDisplayColumn?: string;
  /** The new ref table's name (the "new table" entry's creation stand). */
  newTableName: string;
  /** The enum's options' draft (the create / the edit's stand — the order
   *  is the display order; the existing option's row id stands over the
   *  edit's diff, the added draft's option stands none). */
  enumOptions?: EnumOptionDraft[];
  /** The enum's options' row ids at the form's prefill (the seen's set —
   *  the edit commit's delete set never touches an option added
   *  concurrently over the open form: the user never saw it, so its
   *  removal would stand the silent-loss's stand). */
  enumSeenRowIds?: readonly string[];
  /** The edit mode's column id (the create stands none). */
  editColumnId?: string;
}
/** The enum's option's draft row (the editor's stand — the option's
 *  label + the chip's color; the existing option's row id stands over
 *  the edit's commit's diff). */
interface EnumOptionDraft {
  rowId?: string;
  /** A stable identity for a not-yet-committed draft row (the motion's
   * reorder's key stands it — the index-based key stands the live swap's
   * identity churn). */
  uid?: string;
  name: string;
  color: string | null;
}
/** The header cell's column-drag session (the press stands the snapshot;
 *  the release stands the commit). */
interface ColumnDragSession {
  columnId: string;
  index: number;
  startX: number;
  /** The visible column id sequence at the press (the stale-drop guard). */
  ids: string[];
  /** The full column id sequence, including hidden columns. */
  order: string[];
  /** The frozen column id sequence at the press (the stale-drop guard). */
  frozen: string[];
  /** The drag has crossed the threshold (a sub-threshold press is a click). */
  started: boolean;
  /** The dragged column's width at the press (the parting preview's shift step). */
  startWidth: number;
}
/** The in-flight column-resize press: the column (the one the seam stands
 *  at the right edge of) and the press-time width the delta applies to;
 *  `width` is the live (clamped) width the preview renders and the release
 *  commits; `widthsAtStart` stands the untouched columns' measured widths
 *  at the session's start (the release's WYSIWYG stand reads them); the
 *  session's `widths` lock every column over that measurement (the
 *  preview's source — the flexible columns' live shrink is kept off). */
interface GridColumnResizeSession {
  col: number;
  startX: number;
  startWidth: number;
  width: number;
  visible: string[];
  widthsAtStart: number[];
  /** The session's locked widths (the preview's source — the flexible
   * columns' rendered width at the press, the dragged column's live
   * width). */
  widths: number[];
}

/** The in-flight header-row resize press: the press's y and the height at
 *  the press (the delta's base), the auto height the clamp's floor reads,
 *  and the live (clamped) height the preview renders and the release
 *  commits. */
interface GridHeaderResizeSession {
  startY: number;
  startHeight: number;
  natural: number;
  height: number;
}

/** The grid's table's props (the column tracks' stand: the header's
 * cells / the add-column's chip / the data rows over the grid's shared
 * pointer model). */
interface GridTableProps {
  footer: import("react").ReactNode;
  lockView?: boolean;
  cards: CardWrites;
  columns: BridgeColumn[];
  /** The full column set (the drag's order's stand includes hidden). */
  allColumns: BridgeColumn[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  /** The visible frozen columns' count (the sticky prefix's length). */
  frozenCount?: number;
  onViewChange: (patch: Record<string, unknown>) => void;
  data: ReturnType<typeof useDatabaseTable>;
  rows: DatabaseTableRow[];
  selectedCells: Set<string>;
  pasteRange: Set<string>;
  editingCell: string | null;
  setEditingCell: (key: string | null) => void;
  onCellPointerDown: (
    rowId: string,
    columnId: string,
    rowIndex: number,
    colIndex: number
  ) => (event: ReactPointerEvent<HTMLDivElement>) => void;
  acceptCellClick: (key: string, event: MouseEvent<HTMLDivElement>) => boolean;
  pendingRowId: string | null;
  refTableData: RefTableDataMap;
  filter?: DatabaseFilterPayload;
  readOnly?: boolean;
  sorted?: boolean;
  /** The resolved header-row height (the block's attr over the table
   *  section's value); undefined = the auto height. */
  headerHeight?: number;
  /** The resolved data-row height preset (the track's height + the text
   *  cell's line-clamp). */
  rowHeight?: DatabaseRowHeight;
  /** The header resize's release commit (the block attr / the section
   *  value — the caller's write stand). */
  onHeaderHeightChange?: (height: number) => void;
  /** The header's double-click's reset commit (the default height's
   *  return — the block attr's removal / the section value's clear).
   *  Absent = no reset stand (the read-only's parity). */
  onHeaderHeightReset?: () => void;
  tableRef: { current: HTMLDivElement | null };
  /** The grid's scroll container (the frozen shadow's gate + the strip's
   *  height). */
  scrollerRef: { current: HTMLDivElement | null };
  onTableKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onTablePaste: (event: ClipboardEvent<HTMLDivElement>) => void;
  onTableContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
  onTableBlur: (event: FocusEvent<HTMLDivElement>) => void;
  /** The add-column form's session (the create / the edit's stand). */
  form: ReturnType<typeof useColumnForm>;
  /** The column's removal (the caller fixes the view's params before the
   *  bridge call — the view's prune stands in `GridBody`). */
  onDeleteColumn: (columnId: string) => void;
  columnDeleteDisabled?: boolean;
  convertColumn?: (column: BridgeColumn) => (() => void) | undefined;
  OptionsEditor: ComponentType<{
    options: EnumOptionDraft[];
    onChange: (next: EnumOptionDraft[]) => void;
  }>;
}

/** The grid's body's props (the toolbar / the table's stand over the
 *  block's view attrs — the standalone's stand: the internal state's
 *  merge + the consumer's `onViewChange` persistence hook). */
interface GridBodyProps {
  summaries?: DatabaseAttrs["summaries"];
  blockAttrs?: DatabaseAttrs;
  /** Document viewing and explicit read-only hosts also lock personal layout controls. */
  lockView?: boolean;
  /** The block id's structural hook (the data attribute's stand — the
   *  standalone's stand is absent, the data attribute stands off). */
  blockId?: BlockId;
  bridge: DatabaseBridge;
  projection?: DatabaseProjection;
  tableId: string;
  grants?: DatabaseTableGrants;
  filter?: DatabaseFilterPayload;
  /** The row sort (the block's view attr). */
  sort?: DatabaseSortKey[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  /** The document block's explicit total height (px); absent = auto. */
  height?: number;
  /** The block's own header-row height (px — the document-level stand). */
  headerHeight?: number;
  /** The block's data-row height preset (absent = "normal"). */
  rowHeight?: DatabaseRowHeight;
  /** The table section's header-row height (the consumer's per-table
   *  value): the block's own attr wins over it. */
  sectionHeaderHeight?: number;
  /** The consumer's authoritative total-row read; absent = loaded rows. */
  getRowCount?: (tableId: string) => number | undefined;
  /** The document block height's release commit. */
  onHeightChange?: (height: number) => void;
  /** The header resize's release commit (the caller's write stand:
   *  the block's attr over the document, the section's value over its
   *  own grid). */
  onHeaderHeightChange?: (height: number) => void;
  /** The header's double-click's reset commit (the default height's
   *  return — the block attr's removal / the section value's clear;
   *  absent = no reset stand). */
  onHeaderHeightReset?: () => void;
  /** The view-attrs' write stand (the block's stand: one `updateBlock`
   *  — the CRDT data, the undo step, the wire update; the standalone's
   *  stand: the internal state's merge + the consumer's `onViewChange`
   *  persistence hook). */
  onViewChange: (patch: Record<string, unknown>) => void;
  /** Only one optimistic column repair can own the draft at a time. */
  columnDeleteDisabled?: boolean;
  /** Prunes a removed column or restores its settings after a failed delete. */
  onColumnRepair?: (patch: Record<string, unknown>) => void;
  /** Persists an automatic filter repair without creating a document undo step. */
  onFilterRepair?: (patch: Record<string, unknown>) => void;
  /** The current column order's read at call time (the async tail's stand
   *  — the render-time `columnOrder` prop stands stale over the await).
   *  The absent order stands the bridge's schema order (the attr's no-op). */
  readColumnOrder: () => string[] | undefined;
  readView: () => import("./view-state").GridViewAttrs | undefined;
  /** The read-only stand (the view / published's modes): the grid's data stands rendered, every editing's path (the cells' selection / edit, the rows / columns' operations, the view's attrs, the bridge's writes) stands off. */
  readOnly?: boolean;
}

export type {
  AddColumnFormDraft,
  AddColumnTypeEntry,
  ColumnDragSession,
  GridBodyProps,
  GridColumnResizeSession,
  GridHeaderResizeSession,
  GridTableProps,
  EnumOptionDraft,
  RatingSettingsDraft,
};
