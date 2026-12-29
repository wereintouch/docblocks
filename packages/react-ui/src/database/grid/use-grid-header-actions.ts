/** The grid's header's per-column actions: the column's menu's open /
 * close (the menu's column's id), the rename / the options' edit / the
 * pin / the hide / show / the delete (each a view's commit), and the
 * header's pointer's handlers over the grid's shared drag / seam's
 * sessions (the read-only's modes' write paths stand off). */
import { useState } from "react";

import type { BridgeColumn } from "../bridge";
import type { useDatabaseTable } from "../use-database-table";
import { pinColumn, unpinColumn } from "./column-order";
import type { useColumnForm } from "./use-column-form";
import type { useGridColumnDrag } from "./use-grid-column-drag";
import type { useGridSeamResize } from "./use-grid-seam-resize";

interface GridHeaderActionsContext {
  /** The visible columns (the actions' stand). */
  columns: BridgeColumn[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order. */
  frozenColumns?: string[];
  /** The read-only stand (view / published): the drag / seam's sessions
   *  stand off (the order's / the width's write stands no write). */
  readOnly: boolean;
  /** The table's data (the rename's commit). */
  data: ReturnType<typeof useDatabaseTable>;
  /** The add-column form's session (the options' edit's stand). */
  form: ReturnType<typeof useColumnForm>;
  /** The view's commit (the hide / show's stand). */
  updateView: (patch: Record<string, unknown>) => void;
  /** The column drag's session (the header's press's stand). */
  onColumnPointerDown: ReturnType<typeof useGridColumnDrag>["onColumnPointerDown"];
  onColumnPointerUp: ReturnType<typeof useGridColumnDrag>["onColumnPointerUp"];
  /** The seam resize's session (the header's edge's press's stand). */
  onSeamPointerDown: ReturnType<typeof useGridSeamResize>["onSeamPointerDown"];
  /** The column's removal (the caller fixes the view's params before the
   *  bridge call — the view's prune stands in `GridBody`). */
  onDeleteColumn: (columnId: string) => void;
}

/** The header's per-column handlers (the map's per-item stand over the
 *  grid's shared pointer handlers). */
function useGridHeaderActions({
  columns,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  readOnly,
  data,
  form,
  updateView,
  onColumnPointerDown,
  onColumnPointerUp,
  onSeamPointerDown,
  onDeleteColumn,
}: GridHeaderActionsContext) {
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const frozen = new Set(frozenColumns ?? []);
  const columnMenuChange = (column: BridgeColumn) => (open: boolean) => setColumnMenu(open ? column.id : null);
  const columnRename = (column: BridgeColumn) => (renameName: string) =>
    void data.renameColumn(column.id, renameName).catch(() => undefined);
  const columnEditOptions = (column: BridgeColumn) => {
    if (readOnly || column.system !== undefined) return;
    const reference = column.refKind !== undefined && column.refTableId !== undefined;
    if (reference || column.type === "rating") return () => form.openColumnFormEdit(column);
  };
  const columnHide = (column: BridgeColumn) => () => {
    if (columns.length <= 1) return;
    updateView({ hiddenColumns: [...(hiddenColumns ?? []), column.id] });
  };
  // The pin / unpin stands the manager's write (the frozen list + the
  // positional widths' rebase); the system roles pin like the plain ones.
  const columnPinToggle = (column: BridgeColumn) => () => {
    const result = frozen.has(column.id)
      ? unpinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, column.id)
      : pinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, column.id);
    updateView({
      frozenColumns: result.frozenColumns,
      ...(result.columnWidths !== undefined ? { columnWidths: result.columnWidths } : {}),
    });
  };
  const columnShow = (column: BridgeColumn) => () =>
    updateView({ hiddenColumns: (hiddenColumns ?? []).filter((entryId) => entryId !== column.id) });
  const columnDelete = (column: BridgeColumn) => () => onDeleteColumn(column.id);
  const columnPointerDown = (column: BridgeColumn) => (event: Parameters<typeof onColumnPointerDown>[1]) => {
    // The read-only stand (view / published): the column's drag's session is
    // off (the order's write stands no write).
    if (readOnly) return;
    onColumnPointerDown(column, event);
  };
  const seamPointerDownAt = (seamIndex: number) => (event: Parameters<ReturnType<typeof onSeamPointerDown>>[0]) => {
    // The read-only stand (view / published): the seam's resize's session is
    // off (the width's write stands no write).
    if (readOnly) return;
    onSeamPointerDown(seamIndex)(event);
  };
  const columnPointerUp = (column: BridgeColumn) => (event: Parameters<typeof onColumnPointerUp>[1]) =>
    onColumnPointerUp(column, event);

  return {
    columnMenu,
    columnMenuChange,
    columnRename,
    columnEditOptions,
    columnHide,
    columnPinToggle,
    columnShow,
    columnDelete,
    columnPointerDown,
    seamPointerDownAt,
    columnPointerUp,
  };
}

export { useGridHeaderActions };
export type { GridHeaderActionsContext };
