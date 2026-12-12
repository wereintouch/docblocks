/**
 * The grid's view state over the live schema: the deleted column's
 * residue drops from the filter / the sort / the column view attrs. The
 * normalization runs before every query (a stale view never sends an
 * unknown column to the consumer) and on a column's delete (the attrs
 * heal in the document).
 */
import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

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

/** Conditions have no IDs. Track multiplicity within each group so a new root condition
 * cannot be mistaken for an identical condition in a nested disjunction. */
function columnConditions(filter: DatabaseFilterPayload | undefined, columnId: string) {
  const counts = new Map<string, number>();
  const collect = (group: DatabaseFilterPayload, path: string) => {
    for (const { columnId: id, op, value } of group.conditions) {
      if (id !== columnId) continue;
      const key = JSON.stringify([path, op, value]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    group.groups?.forEach((child, index) => collect(child, `${path}/${index}`));
  };
  if (filter) collect(filter, "");
  return counts;
}

/** Preserve unrelated edits and conditions created against the new type while awaiting a receipt. */
function withoutColumnConditions(
  current: DatabaseFilterPayload,
  columnId: string,
  obsolete: ReadonlyMap<string, number>
): DatabaseFilterPayload {
  const remaining = new Map(obsolete);
  const prune = (filter: DatabaseFilterPayload, path: string): DatabaseFilterPayload => {
    const conditions = filter.conditions.filter(({ columnId: id, op, value }) => {
      if (id !== columnId) return true;
      const key = JSON.stringify([path, op, value]);
      const count = remaining.get(key) ?? 0;
      if (!count) return true;
      remaining.set(key, count - 1);
      return false;
    });
    let changed = conditions.length !== filter.conditions.length;
    const groups = filter.groups?.flatMap((group, index) => {
      const next = prune(group, `${path}/${index}`);
      if (next === group) return [group];
      changed = true;
      return next.conditions.length || next.groups?.length ? [next] : [];
    });
    if (!changed) return filter;
    if (!conditions.length && !groups?.length) return { logic: "and", conditions: [] };
    return { logic: filter.logic, conditions, ...(groups?.length ? { groups } : {}) };
  };
  return prune(current, "");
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

/** The view attrs the delete's prune reads. */
interface GridViewAttrs {
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  frozenColumns?: string[];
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

export {
  columnConditions,
  filterOverColumns,
  normalizeFilter,
  pruneColumnFromView,
  sortOverColumns,
  withoutColumnConditions,
};
export type { ColumnId, GridViewAttrs };
