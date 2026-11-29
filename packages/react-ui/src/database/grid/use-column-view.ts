/**
 * The grid's view over the live schema + the column's removal: the
 * rendered filter / sort derive over the loaded schema (a deleted column's
 * residue is never displayed), and the delete's prune fixes the view's
 * params BEFORE the bridge call — the delete event's refetch (and every
 * client over the doc sync) never sends the unknown column. A failed
 * delete rolls the prune back.
 */
import { useMemo } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { BridgeColumn } from "../bridge";
import { filterOverColumns, pruneColumnFromView, sortOverColumns } from "./view-state";
import type { GridViewAttrs } from "./view-state";

interface UseColumnViewOptions extends GridViewAttrs {
  /** The visible columns (the positional widths' stand). */
  columns: BridgeColumn[];
  /** The loaded schema (undefined until the first snapshot). */
  schemaColumns: BridgeColumn[] | undefined;
  onViewChange: (patch: Record<string, unknown>) => void;
  deleteColumn: (columnId: string) => Promise<void>;
}

interface ColumnView {
  effectiveFilter: DatabaseFilterPayload | undefined;
  effectiveSort: DatabaseSortKey[] | undefined;
  deleteColumn: (columnId: string) => void;
}

function useColumnView({
  filter,
  sort,
  columnOrder,
  hiddenColumns,
  columnWidths,
  columns,
  schemaColumns,
  onViewChange,
  deleteColumn,
}: UseColumnViewOptions): ColumnView {
  // The schema stands unknown on the first render — the raw attrs stand.
  const effectiveFilter = useMemo(
    () => (schemaColumns === undefined ? filter : filterOverColumns(filter, schemaColumns)),
    [filter, schemaColumns]
  );
  const effectiveSort = useMemo(
    () => (schemaColumns === undefined ? sort : sortOverColumns(sort, schemaColumns)),
    [sort, schemaColumns]
  );

  const removeColumn = (columnId: string) => {
    const attrs: GridViewAttrs = { filter, sort, columnOrder, hiddenColumns, columnWidths };
    const patch = pruneColumnFromView(attrs, columnId, columns);
    const previous: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      const value = attrs[key as keyof GridViewAttrs];
      if (value !== undefined) previous[key] = value;
    }
    const changed = Object.keys(patch).length > 0;
    if (changed) onViewChange(patch as Record<string, unknown>);
    void deleteColumn(columnId).catch(() => {
      if (changed) onViewChange(previous);
    });
  };

  return { effectiveFilter, effectiveSort, deleteColumn: removeColumn };
}

export { useColumnView };
export type { ColumnView, UseColumnViewOptions };
