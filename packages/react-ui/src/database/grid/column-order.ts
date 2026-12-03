/** The grid's column-order's derivation: the full order (the system
 * columns stand tail-pinned), the visible columns (the frozen group's
 * prefix over the unfrozen group), the pin / unpin (the frozen list's
 * end-append + the widths' rebase), the group's reorder, and the header
 * drag's drop's mapping. */
import type { BridgeColumn } from "../bridge";

/** The full known id order: explicit ids first, then new schema columns;
 *  the system columns (the consumer's id / created / updated) stand
 *  pinned last whatever the stored order's stand. */
function normalizeColumnOrder(columns: BridgeColumn[] | undefined, columnOrder?: string[]): string[] {
  const all = columns ?? [];
  const byId = new Map(all.map((column) => [column.id, column]));
  const ordered: string[] = [];
  for (const id of columnOrder ?? []) {
    if (!byId.has(id) || ordered.includes(id)) continue;
    ordered.push(id);
    byId.delete(id);
  }
  for (const column of byId.values()) ordered.push(column.id);
  const system = new Set(all.filter((column) => column.system !== undefined).map((column) => column.id));
  return [...ordered.filter((id) => !system.has(id)), ...ordered.filter((id) => system.has(id))];
}

/** The block's visible columns: the frozen group (the `frozenColumns`
 *  pin order — a newly frozen column lands at the end) followed by the
 *  unfrozen group (the full order minus the frozen / hidden ids; the
 *  system columns stay tail-pinned within the unfrozen group). */
function visibleColumns(
  columns: BridgeColumn[] | undefined,
  columnOrder?: string[],
  hiddenColumns?: string[],
  frozenColumns?: string[]
): BridgeColumn[] {
  const byId = new Map((columns ?? []).map((column) => [column.id, column]));
  const hidden = new Set(hiddenColumns ?? []);
  const frozen = new Set(frozenColumns ?? []);
  const fullOrder = normalizeColumnOrder(columns, columnOrder);
  const frozenIds = (frozenColumns ?? []).filter((id) => byId.has(id) && !hidden.has(id));
  const unfrozenIds = fullOrder.filter((id) => !frozen.has(id) && !hidden.has(id));
  return [...frozenIds, ...unfrozenIds].flatMap((id) => {
    const column = byId.get(id);
    return column === undefined ? [] : [column];
  });
}

/** The visible frozen column ids in the pin order (an unknown / hidden id
 *  stands out — the deleted column's residue / the hidden-wins stand). */
function frozenColumnIds(
  columns: BridgeColumn[] | undefined,
  frozenColumns?: string[],
  hiddenColumns?: string[]
): string[] {
  const byId = new Map((columns ?? []).map((column) => [column.id, column]));
  const hidden = new Set(hiddenColumns ?? []);
  return (frozenColumns ?? []).filter((id) => byId.has(id) && !hidden.has(id));
}

/** The width rebase's helper: the positional widths follow the moved
 *  column's visible index change (the before / after visible orders). */
function rebaseWidths(
  before: BridgeColumn[],
  after: BridgeColumn[],
  columnWidths: number[] | undefined,
  columnId: string
): number[] | undefined {
  if (columnWidths === undefined) return undefined;
  const fromIndex = before.findIndex((column) => column.id === columnId);
  const toIndex = after.findIndex((column) => column.id === columnId);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return columnWidths;
  return reorderItems(columnWidths, fromIndex, toIndex);
}

/** Pin a column: its id lands at the end of the frozen list (right of the
 *  already frozen ones) and the positional widths rebase over the visible
 *  move. */
function pinColumn(
  columns: BridgeColumn[] | undefined,
  columnOrder: string[] | undefined,
  hiddenColumns: string[] | undefined,
  frozenColumns: string[] | undefined,
  columnWidths: number[] | undefined,
  columnId: string
): { frozenColumns: string[]; columnWidths?: number[] } {
  const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
  const nextFrozen = [...(frozenColumns ?? []).filter((id) => id !== columnId), columnId];
  const after = visibleColumns(columns, columnOrder, hiddenColumns, nextFrozen);
  return {
    frozenColumns: nextFrozen,
    columnWidths: rebaseWidths(before, after, columnWidths, columnId),
  };
}

/** Unpin a column: its id leaves the frozen list (it returns to its
 *  column-order slot — the system columns return to the tail) and the
 *  positional widths rebase over the visible move. */
function unpinColumn(
  columns: BridgeColumn[] | undefined,
  columnOrder: string[] | undefined,
  hiddenColumns: string[] | undefined,
  frozenColumns: string[] | undefined,
  columnWidths: number[] | undefined,
  columnId: string
): { frozenColumns: string[]; columnWidths?: number[] } {
  const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
  const nextFrozen = (frozenColumns ?? []).filter((id) => id !== columnId);
  const after = visibleColumns(columns, columnOrder, hiddenColumns, nextFrozen);
  return {
    frozenColumns: nextFrozen,
    columnWidths: rebaseWidths(before, after, columnWidths, columnId),
  };
}

/** One immutable list move; an invalid or identity move returns the input. */
function reorderItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return items;
  next.splice(toIndex, 0, moved);
  return next;
}

/** A visible header drop mapped into the full order without moving hidden
 *  ids over an anchor. The unfrozen group only: `toIndex` is the drop
 *  position among the unfrozen stationary columns (the frozen group stands
 *  before them). */
function moveVisibleColumn(
  columns: BridgeColumn[] | undefined,
  columnOrder: string[] | undefined,
  hiddenColumns: string[] | undefined,
  frozenColumns: string[] | undefined,
  columnId: string,
  toIndex: number
): string[] {
  const fullOrder = normalizeColumnOrder(columns, columnOrder);
  const frozenSet = new Set(frozenColumns ?? []);
  const visibleIds = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns).map((column) => column.id);
  const unfrozenVisible = visibleIds.filter((id) => !frozenSet.has(id));
  const stationary = unfrozenVisible.filter((id) => id !== columnId);
  if (stationary.length === unfrozenVisible.length || toIndex < 0 || toIndex > stationary.length) {
    return columnOrder ?? fullOrder;
  }
  // The dragged column vacates its slot first (the hidden / frozen ids keep
  // their relative positions), then re-lands at the drop position among the
  // unfrozen stationary columns.
  const next = fullOrder.filter((id) => id !== columnId);
  const targetId = stationary[toIndex];
  if (targetId !== undefined) {
    next.splice(next.indexOf(targetId), 0, columnId);
    return next;
  }
  const anchorId = stationary.at(-1);
  if (anchorId === undefined) return fullOrder;
  next.splice(next.indexOf(anchorId) + 1, 0, columnId);
  return next;
}

/** A frozen column's drop mapped into the frozen list: `toIndex` is the
 *  drop position among the frozen stationary columns. */
function moveFrozenColumn(
  columns: BridgeColumn[] | undefined,
  frozenColumns: string[] | undefined,
  hiddenColumns: string[] | undefined,
  columnId: string,
  toIndex: number
): string[] {
  const frozenIds = frozenColumnIds(columns, frozenColumns, hiddenColumns);
  const stationary = frozenIds.filter((id) => id !== columnId);
  if (stationary.length === frozenIds.length || toIndex < 0 || toIndex > stationary.length) return frozenIds;
  return [...stationary.slice(0, toIndex), columnId, ...stationary.slice(toIndex)];
}

export {
  frozenColumnIds,
  moveFrozenColumn,
  moveVisibleColumn,
  normalizeColumnOrder,
  pinColumn,
  reorderItems,
  unpinColumn,
  visibleColumns,
};
