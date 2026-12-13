import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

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
}: GridAnchorOptions) {
  const pending = useRef<string | null>(null);
  const previous = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const table = tableRef.current;
    if (!memory || !ready || !scroller || !table) return;

    const remount = previous.current !== table;
    previous.current = table;
    const cells = rowCells(table);
    const rows = cells.map((cell) => cell.dataset.rowId!);
    const columns = Array.from(table.querySelectorAll<HTMLElement>(cellSelector))
      .filter((cell) => cell.dataset.rowId === rows[0])
      .map((cell) => cell.dataset.columnId!);
    const reordered = (before: string[] | undefined, after: string[]) =>
      !!before && (before.length !== after.length || after.some((id, index) => before[index] !== id));
    const changed = reordered(memory.rows, rows) || reordered(memory.columns, columns);
    const snapshot = () => {
      const top = scroller.getBoundingClientRect().top;
      const visible = cells.find((cell) => cell.getBoundingClientRect().bottom > top);
      if (visible) {
        memory.rowId = visible.dataset.rowId;
        memory.offset = visible.getBoundingClientRect().top - top;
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
      const anchor = cells.find((cell) => cell.dataset.rowId === id);
      if (anchor && memory.offset !== undefined) {
        scroller.scrollTop += anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - memory.offset;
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
        const key = `${selected.rowId}\u0000${selected.columnId}`;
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
    const separator = key.indexOf("\u0000");
    if (separator >= 0) memory.selected = { rowId: key.slice(0, separator), columnId: key.slice(separator + 1) };
  });
}

export { useGridAnchor };
export type { GridAnchorMemory };
