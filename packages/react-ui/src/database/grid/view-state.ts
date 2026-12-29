/**
 * The grid's view state over the live schema: the deleted column's
 * residue drops from the filter / the sort / the column view attrs. The
 * normalization runs before every query (a stale view never sends an
 * unknown column to the consumer) and on a column's delete (the attrs
 * heal in the document).
 */
import type { DatabaseFilterPayload, DatabaseSortKey, DatabaseSummary } from "docblocks-core";

import type { GridViewPreferences } from "../bridge";

/** The schema's id-bearing column stand (the grid's `BridgeColumn` / the
 *  wire `Column` both fit). */
interface ColumnId {
  id: string;
}

/** The column ids the view accepts (the live schema). */
function knownColumnIds(columns: ReadonlyArray<ColumnId>): Set<string> {
  return new Set(columns.map((column) => column.id));
}

/**
 * The filter over the known columns: a condition whose column stands
 * unknown drops (the deleted column's residue); the nested groups recurse
 * and a group left with no conditions drops whole — an empty OR group
 * matches nothing over the consumer's evaluation. The root left with no
 * conditions and no groups stands `null` (the "no filter" stand: the
 * caller writes the canonical empty filter, whose `and` logic matches
 * everything).
 */
function normalizeFilter(filter: DatabaseFilterPayload, known: Set<string>): DatabaseFilterPayload | null {
  const conditions = filter.conditions.filter((condition) => known.has(condition.columnId));
  const groups = (filter.groups ?? []).flatMap((group) => {
    const normalized = normalizeFilter(group, known);
    return normalized === null ? [] : [normalized];
  });
  if (conditions.length === 0 && groups.length === 0) return null;
  return { logic: filter.logic, conditions, ...(groups.length > 0 ? { groups } : {}) };
}

/** The filter attr's normalized stand (undefined = no filter). */
function filterOverColumns(
  filter: DatabaseFilterPayload | undefined,
  columns: ReadonlyArray<ColumnId>
): DatabaseFilterPayload | undefined {
  if (filter === undefined) return undefined;
  return normalizeFilter(filter, knownColumnIds(columns)) ?? undefined;
}

/** The sort attr's normalized stand (the unknown columns' keys drop;
 *  undefined / empty = the physical order). */
function sortOverColumns(
  sort: DatabaseSortKey[] | undefined,
  columns: ReadonlyArray<ColumnId>
): DatabaseSortKey[] | undefined {
  if (sort === undefined) return undefined;
  const known = knownColumnIds(columns);
  const keys = sort.filter((key) => known.has(key.columnId));
  return keys.length === 0 ? undefined : keys;
}

/** Summary settings are filtered against the full schema, not just visible columns. */
function summariesOverColumns(summaries: DatabaseSummary[], columns: ReadonlyArray<ColumnId>): DatabaseSummary[] {
  const known = knownColumnIds(columns);
  const kept = summaries.filter(({ columnId }) => known.has(columnId));
  return kept.length === summaries.length ? summaries : kept;
}

interface GridViewAttrs extends GridViewPreferences {
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
}

/**
 * The view patch that drops a deleted column: the filter conditions and
 * the sort keys over it, the column-order / hidden entries, and the
 * positional width entry of the visible column. Only the changed keys
 * stand in the patch (an untouched key writes nothing); the filter left
 * empty stands the canonical empty payload (the `and` logic matches
 * everything).
 */
function pruneColumnFromView(
  attrs: GridViewAttrs,
  columnId: string,
  visibleColumns: ReadonlyArray<ColumnId>,
  schemaColumns: ReadonlyArray<ColumnId> = visibleColumns
): Partial<GridViewAttrs> {
  const patch: Partial<GridViewAttrs> = {};
  const remaining = schemaColumns.filter((column) => column.id !== columnId);
  if (attrs.filter !== undefined) {
    const normalized = normalizeFilter(attrs.filter, knownColumnIds(remaining));
    patch.filter = normalized ?? { logic: "and", conditions: [] };
  }
  if (attrs.sort !== undefined) {
    patch.sort = sortOverColumns(attrs.sort, remaining) ?? [];
  }
  if (attrs.summaries?.some((summary) => summary.columnId === columnId)) {
    patch.summaries = attrs.summaries.filter((summary) => summary.columnId !== columnId);
  }
  if (attrs.columnOrder !== undefined && attrs.columnOrder.includes(columnId)) {
    patch.columnOrder = attrs.columnOrder.filter((id) => id !== columnId);
  }
  if (attrs.hiddenColumns !== undefined && attrs.hiddenColumns.includes(columnId)) {
    patch.hiddenColumns = attrs.hiddenColumns.filter((id) => id !== columnId);
  }
  if (attrs.frozenColumns !== undefined && attrs.frozenColumns.includes(columnId)) {
    patch.frozenColumns = attrs.frozenColumns.filter((id) => id !== columnId);
  }
  if (attrs.columnWidths !== undefined) {
    const visibleIndex = visibleColumns.findIndex((column) => column.id === columnId);
    if (visibleIndex >= 0 && visibleIndex < attrs.columnWidths.length) {
      patch.columnWidths = attrs.columnWidths.filter((_, index) => index !== visibleIndex);
    }
  }
  return patch;
}

/** Unset operands from the filter builder are omitted on both JSON persistence paths. */
function storedFilter({ logic, conditions, groups }: DatabaseFilterPayload): DatabaseFilterPayload {
  return {
    logic,
    conditions: conditions.map(({ value, ...condition }) =>
      value === undefined ? condition : { ...condition, value }
    ),
    ...(groups ? { groups: groups.map(storedFilter) } : groups === null ? { groups: null } : {}),
  };
}

export { filterOverColumns, normalizeFilter, pruneColumnFromView, sortOverColumns, storedFilter, summariesOverColumns };
export type { ColumnId, GridViewAttrs };
