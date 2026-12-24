import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

import type { BridgeColumn } from "../bridge";
import type { UseDatabaseTable } from "../use-database-table";
import { clearGridCells, selectedGridRowIds } from "./grid-cell-actions";

interface GridRangeMenuContext {
  selectedCells: Set<string>;
  data: UseDatabaseTable;
  /** The visible columns (the clear's write gate over the system ones). */
  columns: BridgeColumn[];
  readOnly: boolean;
  onAction?: () => void;
}

interface GridRangePoint {
  x: number;
  y: number;
}

/** Opens the selected range's menu at the right-click release point. */
function useGridRangeMenu({ selectedCells, data, columns, readOnly, onAction }: GridRangeMenuContext) {
  const [anchor, setAnchor] = useState<GridRangePoint | null>(null);
  const pendingOpenRef = useRef<(() => void) | null>(null);
  const canActRef = useRef(false);
  const canAct = !readOnly && selectedCells.size > 1;
  const cancelPendingOpen = useCallback(() => {
    pendingOpenRef.current?.();
    pendingOpenRef.current = null;
  }, []);

  useLayoutEffect(() => {
    canActRef.current = canAct;
    if (!canAct) setAnchor(null);
    return () => {
      canActRef.current = false;
      cancelPendingOpen();
    };
  }, [canAct, cancelPendingOpen]);

  const onTableContextMenu = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (!canActRef.current) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = target?.closest<HTMLElement>("[data-slot='docblocks/database-cell'][data-key]");
    if (cell == null || !selectedCells.has(cell.dataset.key ?? "")) return;
    event.preventDefault();
    cancelPendingOpen();
    const open = (x: number, y: number) => {
      cancelPendingOpen();
      if (canActRef.current) setAnchor({ x, y });
    };
    if (event.buttons === 0) {
      const task = window.setTimeout(() => open(event.clientX, event.clientY), 0);
      pendingOpenRef.current = () => window.clearTimeout(task);
      return;
    }
    // Opening under a held right button lets its release select the first item.
    const onUp = (up: PointerEvent) => {
      if (up.button === 2) open(up.clientX, up.clientY);
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cancelPendingOpen);
    pendingOpenRef.current = () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancelPendingOpen);
    };
  };

  const clearRange = (): void => {
    if (!canActRef.current) return;
    onAction?.();
    void clearGridCells(selectedCells, data, columns).catch(() => undefined);
  };
  const deleteRows = (): void => {
    if (!canActRef.current) return;
    onAction?.();
    void data.removeRows(selectedGridRowIds(selectedCells)).catch(() => undefined);
  };
  const onOpenChange = (open: boolean): void => {
    if (!open) setAnchor(null);
  };

  return { anchor: canAct ? anchor : null, clearRange, deleteRows, onOpenChange, onTableContextMenu };
}

export { useGridRangeMenu };
export type { GridRangePoint };
