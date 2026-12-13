import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { cellIdsOf, cellKeyOf } from "./cell-text";
import type { useGridCellInteraction } from "./use-grid-cell-interaction";

interface GridAnchorMemory {
  rows?: string[];
  columns?: string[];
  rowId?: string;
  offset?: number;
  left?: number;
  selected?: { rowId: string; columnId: string };
  focused?: boolean;
}

type Interaction = ReturnType<typeof useGridCellInteraction>;
interface GridAnchorOptions {
  scrollerRef: RefObject<HTMLDivElement | null>;
  tableRef: RefObject<HTMLDivElement | null>;
  memory: GridAnchorMemory | undefined;
  ready: boolean;
  selectCell: Interaction["selectCell"];
  clearSelection: () => void;
  selectedCells: Interaction["selectedCells"];
  editingCell: Interaction["editingCell"];
  rows?: { rowId: string }[];
  columns?: { id: string }[];
}

const cellSelector = '[data-slot="docblocks/database-cell"][data-row-id][data-column-id]';

function rowCells(table: HTMLElement): HTMLElement[] {
  const seen = new Set<string>();
  return Array.from(table.querySelectorAll<HTMLElement>(cellSelector)).filter((cell) => {
    const id = cell.dataset.rowId!;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function useGridAnchor({
  scrollerRef,
  tableRef,
  memory,
  ready,
  selectCell,
  clearSelection,
  selectedCells,
  editingCell,
  rows: allRows,
  columns: allColumns,
}: GridAnchorOptions) {
  const pending = useRef<string | null>(null);
  const previous = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const table = tableRef.current;
    if (!memory || !ready || !scroller || !table) return;

    const remount = previous.current !== table;
    previous.current = table;
    const rows = allRows?.map((row) => row.rowId) ?? rowCells(table).map((cell) => cell.dataset.rowId!);
    const columns =
      allColumns?.map((column) => column.id) ??
      Array.from(table.querySelectorAll<HTMLElement>(cellSelector))
        .filter((cell) => cell.dataset.rowId === rows[0])
        .map((cell) => cell.dataset.columnId!);
    const rowTop = (id: string): number | undefined => {
      const currentCells = rowCells(table);
      const cell = currentCells.find((entry) => entry.dataset.rowId === id);
      if (cell) return cell.getBoundingClientRect().top;
      const sample = currentCells[0];
      if (!sample) return undefined;
      const rect = sample.getBoundingClientRect();
      const sampleIndex = rows.indexOf(sample.dataset.rowId!);
      const index = rows.indexOf(id);
      if (rect.height <= 0 || sampleIndex < 0 || index < 0) return undefined;
      return rect.top + (index - sampleIndex) * rect.height;
    };
    const reordered = (before: string[] | undefined, after: string[]) =>
      !!before && (before.length !== after.length || after.some((id, index) => before[index] !== id));
    const changed = reordered(memory.rows, rows) || reordered(memory.columns, columns);
    const snapshot = () => {
      const top = scroller.getBoundingClientRect().top;
      // The first mounted row is enough to locate the viewport on fixed tracks.
      // Do not enumerate every visible cell on each selection or scroll event.
      const sample = table.querySelector<HTMLElement>(cellSelector);
      const sampleRect = sample?.getBoundingClientRect();
      const sampleIndex = sample ? rows.indexOf(sample.dataset.rowId!) : -1;
      if (allRows && sampleRect && sampleRect.height > 0 && sampleIndex >= 0) {
        const index = Math.max(
          0,
          Math.min(rows.length - 1, sampleIndex + Math.floor((top - sampleRect.top) / sampleRect.height))
        );
        memory.rowId = rows[index];
        memory.offset = sampleRect.top + (index - sampleIndex) * sampleRect.height - top;
      } else {
        const visible = rowCells(table).find((cell) => cell.getBoundingClientRect().bottom > top);
        if (visible) {
          memory.rowId = visible.dataset.rowId;
          memory.offset = visible.getBoundingClientRect().top - top;
        }
      }
      memory.rows = rows;
      memory.columns = columns;
      memory.left = scroller.scrollLeft;
    };

    if (memory.rows && (changed || remount)) {
      let id = memory.rowId;
      if (id && !rows.includes(id)) {
        const index = memory.rows.indexOf(id);
        id =
          memory.rows.slice(index + 1).find((row) => rows.includes(row)) ??
          memory.rows
            .slice(0, index)
            .reverse()
            .find((row) => rows.includes(row));
      }
      const anchorTop = id ? rowTop(id) : undefined;
      if (anchorTop !== undefined && memory.offset !== undefined) {
        scroller.scrollTop += anchorTop - scroller.getBoundingClientRect().top - memory.offset;
        scroller.dispatchEvent(new Event("scroll"));
      }
      if (memory.left !== undefined) scroller.scrollLeft = memory.left;
    }

    const selected = memory.selected;
    const active = document.activeElement;
    if (selected && editingCell === null && (changed || remount)) {
      if (!rows.includes(selected.rowId) || !columns.includes(selected.columnId)) {
        memory.selected = undefined;
        pending.current = null;
        clearSelection();
      } else {
        const key = cellKeyOf(selected.rowId, selected.columnId);
        if (!selectedCells.has(key)) {
          pending.current = key;
          selectCell(selected.rowId, selected.columnId);
        }
        if (memory.focused && (active === document.body || active === table)) table.focus({ preventScroll: true });
      }
    }
    snapshot();

    const onScroll = () => snapshot();
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      memory.focused = target === table;
    };
    scroller.addEventListener("scroll", onScroll);
    document.addEventListener("focusin", onFocus);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      document.removeEventListener("focusin", onFocus);
    };
  });

  useLayoutEffect(() => {
    if (!memory || !ready || editingCell !== null) return;
    if (pending.current !== null) {
      if (!selectedCells.has(pending.current)) return;
      pending.current = null;
    }
    if (selectedCells.size !== 1) {
      memory.selected = undefined;
      return;
    }
    const key = selectedCells.values().next().value as string;
    const [rowId, columnId] = cellIdsOf(key);
    memory.selected = { rowId, columnId };
  });
}

export { useGridAnchor };
export type { GridAnchorMemory };
