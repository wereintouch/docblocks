/** Grid-local selection, pointer gestures, clipboard and keyboard focus. */
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";

import type { BridgeColumn } from "../bridge";
import type { UseDatabaseTable } from "../use-database-table";
import { cellKeyOf } from "./cell-text";
import { DRAG_START_THRESHOLD_PX } from "./constants";
import { handleGridCellKeyDown } from "./grid-cell-keyboard";
import { handleGridCellPaste } from "./grid-cell-paste";
import { GridMentionContext } from "./mention-context";
import { plainCellEvent, useGridCellClick } from "./use-grid-cell-click";
import { useGridRangeMenu } from "./use-grid-range-menu";
import type { RefTableDataMap } from "./use-ref-tables";

interface GridCellInteractionDeps {
  tableId: string;
  refTableData: RefTableDataMap;
  rows: UseDatabaseTable["rows"];
  columns: BridgeColumn[];
  locale: string;
  data: UseDatabaseTable;
  tableRef: RefObject<HTMLDivElement | null>;
  readOnly?: boolean;
}

/** The selection's frame (the rectangle's anchor + the cursor over the
 * cells' indices). */
interface GridCellSelectionFrame {
  anchorR: number;
  anchorC: number;
  cursorR: number;
  cursorC: number;
}

function useGridCellInteraction({
  tableId,
  refTableData,
  rows,
  columns,
  locale,
  data,
  tableRef,
  readOnly = false,
}: GridCellInteractionDeps) {
  const [selectionFrame, setSelectionFrame] = useState<GridCellSelectionFrame | null>(null);
  const [editingCell, setEditingCell] = useState<string | null>(null);
  // Close the draft in the same render that disables cell writes.
  if (readOnly && editingCell !== null) setEditingCell(null);
  const [pasteRange, setPasteRange] = useState<Set<string>>(new Set());
  const clearPasteRange = useCallback((): void => {
    setPasteRange((current) => (current.size === 0 ? current : new Set()));
  }, []);
  const updateSelectionFrame: typeof setSelectionFrame = useCallback(
    (value) => {
      clearPasteRange();
      setSelectionFrame(value);
    },
    [clearPasteRange]
  );
  const updateEditingCell: typeof setEditingCell = useCallback(
    (value) => {
      if (value !== null) clearPasteRange();
      setEditingCell(value);
    },
    [clearPasteRange]
  );
  // The selection's set (the rectangle over the frame's corners — the
  // cells' keys stand from the live rows / columns by their indices).
  const selectedCells = useMemo(() => {
    const keys = new Set<string>();
    if (selectionFrame === null) return keys;
    const rMin = Math.min(selectionFrame.anchorR, selectionFrame.cursorR);
    const rMax = Math.max(selectionFrame.anchorR, selectionFrame.cursorR);
    const cMin = Math.min(selectionFrame.anchorC, selectionFrame.cursorC);
    const cMax = Math.max(selectionFrame.anchorC, selectionFrame.cursorC);
    for (let ri = rMin; ri <= rMax; ri += 1) {
      for (let ci = cMin; ci <= cMax; ci += 1) {
        const row = rows[ri];
        const column = columns[ci];
        if (row === undefined || column === undefined) continue;
        keys.add(cellKeyOf(row.rowId, column.id));
      }
    }
    return keys;
  }, [selectionFrame, rows, columns]);
  const cellDragRef = useRef<{
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const { arm, cancel, acceptCellClick } = useGridCellClick(selectedCells, readOnly);

  // A finished edit returns keyboard navigation to the grid, never stealing
  // focus from another field that the user moved to explicitly.
  const previousEdit = useRef(editingCell);
  useLayoutEffect(() => {
    const previous = previousEdit.current;
    previousEdit.current = editingCell;
    if (readOnly || !previous || editingCell || !selectedCells.has(previous)) return;
    const active = document.activeElement;
    // Portaled editors can still own focus during their exit animation.
    if (active === document.body || active?.closest('[data-slot="popover-content"][data-state="closed"]')) {
      tableRef.current?.focus({ preventScroll: true });
    }
  }, [editingCell, selectedCells, readOnly, tableRef]);
  const onCellPointerDown =
    (rowId: string, colId: string, r: number, c: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
      cancel();
      if (readOnly || !plainCellEvent(event)) return;
      clearPasteRange();
      const key = cellKeyOf(rowId, colId);
      if (editingCell === key) {
        // The second press of a double-click can land on the newly opened
        // picker's anchor. It must not blur or dismiss the picker.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // An exiting picker must not schedule an outside-click dismissal for
      // the gesture that reopens it before its animation has finished.
      if (arm(key)) event.stopPropagation();
      cellDragRef.current = { startX: event.clientX, startY: event.clientY, moved: false };
      setEditingCell(null);
      if (
        selectionFrame?.anchorR !== r ||
        selectionFrame.anchorC !== c ||
        selectionFrame.cursorR !== r ||
        selectionFrame.cursorC !== c
      )
        setSelectionFrame({ anchorR: r, anchorC: c, cursorR: r, cursorC: c });
      tableRef.current?.focus({ preventScroll: true });
    };

  // A drag can leave the table, but it cannot extend into another grid.
  useEffect(() => {
    const move = (moveEvent: PointerEvent) => {
      const session = cellDragRef.current;
      if (session === null) return;
      if (!session.moved) {
        if (
          Math.hypot(moveEvent.clientX - session.startX, moveEvent.clientY - session.startY) < DRAG_START_THRESHOLD_PX
        )
          return;
        session.moved = true;
        cancel();
      }
      if (typeof document.elementFromPoint !== "function") return; // the headless DOM
      const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const cellEl =
        el instanceof Element
          ? el.closest<HTMLElement>("[data-slot='docblocks/database-cell'][data-row][data-col]")
          : null;
      if (cellEl === null || !tableRef.current?.contains(cellEl)) return;
      const row = Number(cellEl.dataset.row);
      const col = Number(cellEl.dataset.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) return;
      // The region stands the frame's cursor move (the anchor — the
      // press's cell — stands; the selection's set re-derives).
      setSelectionFrame((frame) =>
        frame === null || (frame.cursorR === row && frame.cursorC === col)
          ? frame
          : { ...frame, cursorR: row, cursorC: col }
      );
    };
    const end = (event: PointerEvent) => {
      if (event.type === "pointercancel") cancel();
      cellDragRef.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      cellDragRef.current = null;
    };
  }, []);

  const provider = useContext(GridMentionContext);
  const onTableKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Native editors and portaled pickers own their keyboard interaction.
    if (event.target !== event.currentTarget) return;
    clearPasteRange();
    handleGridCellKeyDown(event, {
      provider,
      readOnly,
      rows,
      columns,
      locale,
      data,
      tableId,
      refTableData,
      selectionFrame,
      editingCell,
      selectedCells,
      setSelectionFrame: updateSelectionFrame,
      setEditingCell: updateEditingCell,
    });
  };

  /** The clipboard's paste (the mixed batch: the TSV's grid stands from
   *  the selection's anchor cell over the grid's own columns — the
   *  updates + the creates over one `batchRows`). */
  const commitPaste = async (event: React.ClipboardEvent<HTMLDivElement>): Promise<void> => {
    try {
      const highlights = await handleGridCellPaste(event, {
        readOnly,
        tableId,
        rows,
        columns,
        data,
        selectionFrame,
        refTableData,
      });
      if (highlights === null) return;
      const keys = new Set<string>();
      for (const highlight of highlights) {
        for (const columnId of highlight.columnIds) keys.add(cellKeyOf(highlight.rowId, columnId));
      }
      setPasteRange(keys);
    } catch {
      // The row operation exposes its typed failure through the grid error state.
    }
  };
  const onTablePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    clearPasteRange();
    void commitPaste(event);
  };

  // Outside presses dismiss selection; portaled pickers are part of the grid.
  useEffect(() => {
    if (selectionFrame === null) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target !== null && (target as Element).closest?.("[data-radix-popper-content-wrapper]") !== null) return;
      if (tableRef.current === null || !tableRef.current.contains(event.target as Node)) {
        setSelectionFrame(null);
        setEditingCell(null);
        clearPasteRange();
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [selectionFrame]);

  const rangeMenu = useGridRangeMenu({ selectedCells, data, columns, readOnly, onAction: clearPasteRange });

  function selectCell(rowId: string, columnId: string) {
    const r = rows.findIndex((row) => row.rowId === rowId);
    const c = columns.findIndex((column) => column.id === columnId);
    if (readOnly || r < 0 || c < 0) return;
    setEditingCell(null);
    updateSelectionFrame({ anchorR: r, anchorC: c, cursorR: r, cursorC: c });
  }

  return {
    clearSelection: () => updateSelectionFrame(null),
    selectCell,
    editingCell,
    setEditingCell: updateEditingCell,
    pasteRange,
    selectedCells,
    acceptCellClick,
    onCellPointerDown,
    onTableKeyDown,
    onTablePaste,
    rangeMenu,
  };
}

export { useGridCellInteraction };
export type { GridCellSelectionFrame };
