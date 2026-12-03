/** The column manager's session: the popover's open state, the two
 * groups' draft orders (the drag's live preview — the close drops them),
 * the release's commit (the pointer's true release position's hit test
 * over the rows' midpoints), the arrows' moves, and the visibility /
 * pin's toggles (each a one-view-patch commit over the block's attrs). */
import { useRef, useState } from "react";

import type { BridgeColumn } from "../bridge";
import {
  frozenColumnIds,
  normalizeColumnOrder,
  pinColumn,
  reorderItems,
  unpinColumn,
  visibleColumns,
} from "./column-order";
import { pointerYOf } from "./pointer";

interface ColumnManagerContext {
  columns: BridgeColumn[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  onViewChange: (patch: Record<string, unknown>) => void;
}

/** The manager's session state + handlers (the component's render's
 *  inputs — the groups' draft orders, the rows' lookups, the commits). */
interface ColumnManagerSession {
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  frozenRef: { current: HTMLDivElement | null };
  unfrozenRef: { current: HTMLDivElement | null };
  /** The column's id → column map (the group's rows' render). */
  byId: Map<string, BridgeColumn>;
  /** The frozen group's live order (the drag's draft over the committed's pin order). */
  frozenOrder: string[];
  /** The unfrozen group's live order (the drag's draft over the committed's stand). */
  unfrozenOrder: string[];
  hidden: Set<string>;
  hiddenCount: number;
  visibleCount: number;
  onReorderFrozen: (order: string[]) => void;
  onReorderUnfrozen: (order: string[]) => void;
  onDragEndFrozen: (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => void;
  onDragEndUnfrozen: (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => void;
  onMoveFrozen: (columnId: string, delta: number) => void;
  onMoveUnfrozen: (columnId: string, delta: number) => void;
  onToggle: (columnId: string) => void;
  onPinToggle: (columnId: string) => void;
}

function useColumnManager({
  columns,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  onViewChange,
}: ColumnManagerContext): ColumnManagerSession {
  const [open, setOpen] = useState(false);
  const [draftFrozen, setDraftFrozen] = useState<string[] | null>(null);
  const [draftUnfrozen, setDraftUnfrozen] = useState<string[] | null>(null);
  const frozenRef = useRef<HTMLDivElement | null>(null);
  const unfrozenRef = useRef<HTMLDivElement | null>(null);

  const fullOrder = normalizeColumnOrder(columns, columnOrder);
  const frozenIds = frozenColumnIds(columns, frozenColumns);
  const frozenSet = new Set(frozenIds);
  const unfrozenOrder = fullOrder.filter((id) => !frozenSet.has(id));
  const frozenOrder = draftFrozen ?? frozenIds;
  const unfrozenDraft = draftUnfrozen ?? unfrozenOrder;

  const hidden = new Set(hiddenColumns ?? []);
  const hiddenCount = columns.filter((column) => hidden.has(column.id)).length;
  const visibleCount = columns.length - hiddenCount;

  const onOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setDraftFrozen(null);
      setDraftUnfrozen(null);
    }
  };

  const rebaseWidths = (before: BridgeColumn[], after: BridgeColumn[], columnId: string): number[] | undefined => {
    if (columnWidths === undefined) return undefined;
    const fromIndex = before.findIndex((column) => column.id === columnId);
    const toIndex = after.findIndex((column) => column.id === columnId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return columnWidths;
    return reorderItems(columnWidths, fromIndex, toIndex);
  };

  // The frozen group's reorder: only the `frozenColumns` list changes (the
  // `columnOrder` keeps the frozen ids — the visual order overrides them).
  const commitFrozenOrder = (columnId: string, nextFrozen: string[]) => {
    const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
    const after = visibleColumns(columns, columnOrder, hiddenColumns, nextFrozen);
    onViewChange({
      frozenColumns: nextFrozen,
      ...(rebaseWidths(before, after, columnId) !== undefined
        ? { columnWidths: rebaseWidths(before, after, columnId) }
        : {}),
    });
    setDraftFrozen(nextFrozen);
  };

  // The unfrozen group's reorder: the full order commits, the frozen ids
  // keep their column-order slots (the visual order overrides them anyway).
  const commitUnfrozenOrder = (columnId: string, nextUnfrozen: string[]) => {
    const nextColumnOrder = normalizeColumnOrder(columns, [...nextUnfrozen, ...frozenIds]);
    const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
    const after = visibleColumns(columns, nextColumnOrder, hiddenColumns, frozenColumns);
    onViewChange({
      columnOrder: nextColumnOrder,
      ...(rebaseWidths(before, after, columnId) !== undefined
        ? { columnWidths: rebaseWidths(before, after, columnId) }
        : {}),
    });
    setDraftUnfrozen(nextUnfrozen);
  };

  // The release's commit (the pointer's true's release position's stand):
  // the rows' midpoints' hit test over the current display's order. The
  // no-op's check stands over the committed order (the draft stands the
  // preview's reorder's stand — a draft that equals the release's target
  // stands the no-op's stand over the write's, the drag's commit's loss).
  const commitAtPointer = (
    columnId: string,
    clientY: number,
    groupRef: { current: HTMLDivElement | null },
    committedOrder: string[],
    frozen: boolean
  ): void => {
    const group = groupRef.current;
    if (group === null) return;
    const rows = Array.from(group.children).filter((row): row is HTMLElement => row instanceof HTMLElement);
    const displayed = rows
      .map((row) =>
        row.querySelector<HTMLElement>("[data-slot='docblocks/database-column-move']")?.getAttribute("data-column-id")
      )
      .filter((id): id is string => id !== null);
    if (displayed.length === 0 || displayed.includes(columnId) === false) return;
    const others = displayed.filter((id) => id !== columnId);
    let insertAt = 0;
    for (const row of rows) {
      const id = row
        .querySelector<HTMLElement>("[data-slot='docblocks/database-column-move']")
        ?.getAttribute("data-column-id");
      if (id === null || id === columnId) continue;
      const rect = row.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) insertAt += 1;
    }
    const groupCount = committedOrder.length;
    const bounded = frozen ? insertAt : Math.max(0, Math.min(insertAt, groupCount - 1));
    const newOrder = [...others.slice(0, bounded), columnId, ...others.slice(bounded)];
    if (newOrder.every((id, index) => committedOrder[index] === id)) {
      if (frozen) setDraftFrozen(null);
      else setDraftUnfrozen(null);
      return;
    }
    if (frozen) commitFrozenOrder(columnId, newOrder);
    else commitUnfrozenOrder(columnId, newOrder);
  };

  const onDragEndFrozen = (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => {
    const pointerY = pointerYOf(event);
    if (pointerY === null) {
      setDraftFrozen(null);
      return;
    }
    commitAtPointer(columnId, pointerY, frozenRef, frozenIds, true);
  };
  const onDragEndUnfrozen = (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => {
    const pointerY = pointerYOf(event);
    if (pointerY === null) {
      setDraftUnfrozen(null);
      return;
    }
    commitAtPointer(columnId, pointerY, unfrozenRef, unfrozenOrder, false);
  };

  const onMoveFrozen = (columnId: string, delta: number) => {
    const fromIndex = frozenOrder.indexOf(columnId);
    const toIndex = fromIndex + delta;
    if (fromIndex < 0 || toIndex < 0 || toIndex >= frozenOrder.length) return;
    commitFrozenOrder(columnId, reorderItems(frozenOrder, fromIndex, toIndex));
  };
  const onMoveUnfrozen = (columnId: string, delta: number) => {
    const fromIndex = unfrozenDraft.indexOf(columnId);
    const toIndex = Math.min(fromIndex + delta, unfrozenDraft.length - 1);
    if (fromIndex < 0 || toIndex < 0 || toIndex >= unfrozenDraft.length) return;
    commitUnfrozenOrder(columnId, reorderItems(unfrozenDraft, fromIndex, toIndex));
  };

  // The visibility / the pin's commit stands the committed state: the
  // drag's drafts drop (a draft could carry the id the commit moved out of
  // its group, so the two lists would show one column twice).
  const dropDrafts = () => {
    setDraftFrozen(null);
    setDraftUnfrozen(null);
  };

  const onToggle = (columnId: string) => {
    const isHidden = hidden.has(columnId);
    if (!isHidden && visibleCount === 1) return;
    const nextHidden = isHidden ? [...hidden].filter((id) => id !== columnId) : [...hidden, columnId];
    dropDrafts();
    onViewChange({ hiddenColumns: nextHidden });
  };

  const onPinToggle = (columnId: string) => {
    dropDrafts();
    if (frozenSet.has(columnId)) {
      const result = unpinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, columnId);
      onViewChange({
        frozenColumns: result.frozenColumns,
        ...(result.columnWidths !== undefined ? { columnWidths: result.columnWidths } : {}),
      });
    } else {
      const result = pinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, columnId);
      onViewChange({
        frozenColumns: result.frozenColumns,
        ...(result.columnWidths !== undefined ? { columnWidths: result.columnWidths } : {}),
      });
    }
  };

  const byId = new Map(columns.map((column) => [column.id, column]));

  return {
    open,
    onOpenChange,
    frozenRef,
    unfrozenRef,
    byId,
    frozenOrder,
    // The group's values stand the live draft (the drag's stand — the
    // committed order stands no live preview over the drag's flight).
    unfrozenOrder: unfrozenDraft,
    hidden,
    hiddenCount,
    visibleCount,
    onReorderFrozen: setDraftFrozen,
    onReorderUnfrozen: setDraftUnfrozen,
    onDragEndFrozen,
    onDragEndUnfrozen,
    onMoveFrozen,
    onMoveUnfrozen,
    onToggle,
    onPinToggle,
  };
}

export { useColumnManager };
export type { ColumnManagerSession };
