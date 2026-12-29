/** The grid's columns' view wiring: the visible columns (the frozen
 * group's prefix over the unfrozen group) + the frozen count, and the
 * view's prune over the column's removal (the `useColumnView`'s stand —
 * the params fix before the bridge call, a failed delete rolls the prune
 * back). */
import { useMemo } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey, DatabaseSummary } from "docblocks-core";

import type { BridgeColumn } from "../bridge";
import { frozenColumnIds, visibleColumns } from "./column-order";
import { useColumnView } from "./use-column-view";
import type { GridViewAttrs } from "./view-state";

interface GridColumnsContext {
  /** The loaded schema (undefined until the first snapshot). */
  schemaColumns: BridgeColumn[] | undefined;
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  filter?: DatabaseFilterPayload;
  /** The row sort (the block's view attr). */
  sort?: DatabaseSortKey[];
  summaries?: DatabaseSummary[];
  onViewChange: (patch: Record<string, unknown>) => void;
  readView: () => GridViewAttrs | undefined;
  readOnly: boolean;
  viewSession: object;
  /** The bridge column's removal (the delete's prune's roll-back target). */
  removeColumn: (columnId: string) => Promise<void>;
  /** The bootstrap's normalized view (a column deleted outside the grid):
   *  the block's attrs heal over it. */
  normalizedView?: {
    filter?: DatabaseFilterPayload;
    sort?: DatabaseSortKey[];
  };
}

interface GridColumns {
  /** The visible columns (the frozen group's prefix). */
  columns: BridgeColumn[];
  /** The visible frozen columns' count (the sticky prefix's length). */
  frozenCount: number;
  effectiveFilter: DatabaseFilterPayload | undefined;
  effectiveSort: DatabaseSortKey[] | undefined;
  effectiveSummaries: DatabaseSummary[] | undefined;
  /** The column's removal (the view's prune over the bridge call). */
  deleteColumn: (columnId: string) => void;
}

function useGridColumns({
  schemaColumns,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  filter,
  sort,
  summaries,
  onViewChange,
  readView,
  readOnly,
  viewSession,
  removeColumn,
  normalizedView,
}: GridColumnsContext): GridColumns {
  const columns = useMemo(
    () => visibleColumns(schemaColumns, columnOrder, hiddenColumns, frozenColumns),
    [schemaColumns, columnOrder, hiddenColumns, frozenColumns]
  );
  const frozenCount = frozenColumnIds(schemaColumns, frozenColumns, hiddenColumns).length;

  // The view over the live schema + the column's removal's prune (the
  // params stand fixed before the bridge call; a failed delete rolls the
  // prune back).
  const { effectiveFilter, effectiveSort, effectiveSummaries, deleteColumn } = useColumnView({
    filter,
    sort,
    summaries,
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    columns,
    schemaColumns,
    onViewChange,
    readView,
    readOnly,
    viewSession,
    deleteColumn: removeColumn,
    normalizedView,
  });

  return { columns, frozenCount, effectiveFilter, effectiveSort, effectiveSummaries, deleteColumn };
}

export { useGridColumns };
export type { GridColumns, GridColumnsContext };
