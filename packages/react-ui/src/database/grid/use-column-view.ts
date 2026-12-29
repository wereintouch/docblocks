/**
 * The grid's view over the live schema + the column's removal: the
 * rendered filter / sort derive over the loaded schema (a deleted column's
 * residue is never displayed), and the delete's prune fixes the view's
 * params BEFORE the bridge call — the delete event's refetch (and every
 * client over the doc sync) never sends the unknown column. A failed
 * delete rolls the prune back.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey, DatabaseSummary } from "docblocks-core";

import type { BridgeColumn } from "../bridge";
import { filterOverColumns, pruneColumnFromView, sortOverColumns, summariesOverColumns } from "./view-state";
import type { GridViewAttrs } from "./view-state";

interface UseColumnViewOptions extends GridViewAttrs {
  /** The visible columns (the positional widths' stand). */
  columns: BridgeColumn[];
  /** The loaded schema (undefined until the first snapshot). */
  schemaColumns: BridgeColumn[] | undefined;
  onViewChange: (patch: Record<string, unknown>) => void;
  readView: () => GridViewAttrs | undefined;
  readOnly: boolean;
  viewSession: object;
  deleteColumn: (columnId: string) => Promise<void>;
  /** The bootstrap's normalized view (a column deleted outside the grid):
   *  the block's attrs heal over it. */
  normalizedView?: {
    filter?: DatabaseFilterPayload;
    sort?: DatabaseSortKey[];
  };
}

interface ColumnView {
  effectiveFilter: DatabaseFilterPayload | undefined;
  effectiveSort: DatabaseSortKey[] | undefined;
  effectiveSummaries: DatabaseSummary[] | undefined;
  deleteColumn: (columnId: string) => void;
}

function useColumnView({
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
  deleteColumn,
  normalizedView,
}: UseColumnViewOptions): ColumnView {
  const active = useRef<object | null>(null);
  const pending = useRef<(() => void)[]>([]);
  const latest = useRef({ readOnly, readView, onViewChange });
  useLayoutEffect(() => {
    latest.current = { readOnly, readView, onViewChange };
  });
  useLayoutEffect(() => {
    active.current = viewSession;
    return () => {
      active.current = null;
      pending.current = [];
    };
  }, [viewSession]);
  useLayoutEffect(() => {
    if (readOnly) return;
    const retries = pending.current.splice(0);
    for (const retry of retries) retry();
  }, [readOnly]);

  // The schema stands unknown on the first render — the raw attrs stand.
  const effectiveFilter = useMemo(
    () => (schemaColumns === undefined ? filter : filterOverColumns(filter, schemaColumns)),
    [filter, schemaColumns]
  );
  const effectiveSort = useMemo(
    () => (schemaColumns === undefined ? sort : sortOverColumns(sort, schemaColumns)),
    [sort, schemaColumns]
  );
  const effectiveSummaries = useMemo(
    () =>
      schemaColumns === undefined || summaries === undefined
        ? summaries
        : summariesOverColumns(summaries, schemaColumns),
    [summaries, schemaColumns]
  );

  // The stale view's repair: the bootstrap normalized the view over the
  // fresh schema (a column deleted outside the grid) — the attrs heal in
  // one doc write, so the invalid columns never reach the consumer again.
  useEffect(() => {
    if (normalizedView === undefined) return;
    onViewChange({
      filter: normalizedView.filter ?? { logic: "and", conditions: [] },
      sort: normalizedView.sort ?? [],
    });
  }, [normalizedView, onViewChange]);

  const removeColumn = (columnId: string) => {
    const attrs: GridViewAttrs = { filter, sort, summaries, columnOrder, hiddenColumns, columnWidths, frozenColumns };
    const patch = pruneColumnFromView(attrs, columnId, columns, schemaColumns);
    const previous: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      const value = attrs[key as keyof GridViewAttrs];
      if (value !== undefined) previous[key] = value;
    }
    const changed = Object.keys(patch).length > 0;
    if (changed) onViewChange(patch as Record<string, unknown>);
    // The deletion reports its error; this handler restores the view patch.
    void deleteColumn(columnId).catch(() => {
      if (active.current !== viewSession) return;
      const rollback = () => {
        const current = latest.current.readView();
        if (!changed || current === undefined) return;
        const restored: Record<string, unknown> = {};
        for (const key of Object.keys(patch) as (keyof GridViewAttrs)[]) {
          if (structurallyEqual(current[key], patch[key])) restored[key] = previous[key];
        }
        if (patch.columnWidths !== undefined) {
          const layoutKeys = ["columnOrder", "hiddenColumns", "frozenColumns", "columnWidths"] as const;
          if (layoutKeys.some((key) => !structurallyEqual(current[key], patch[key] ?? attrs[key]))) {
            delete restored.columnWidths;
            delete restored.columnOrder;
            delete restored.hiddenColumns;
            delete restored.frozenColumns;
          }
        }
        if (Object.keys(restored).length > 0) latest.current.onViewChange(restored);
      };
      if (latest.current.readOnly) pending.current.push(rollback);
      else rollback();
    });
  };

  return { effectiveFilter, effectiveSort, effectiveSummaries, deleteColumn: removeColumn };
}

function structurallyEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return leftKeys.every((key) => Object.hasOwn(b, key) && structurallyEqual(a[key], b[key]));
}

export { useColumnView };
export type { ColumnView, UseColumnViewOptions };
