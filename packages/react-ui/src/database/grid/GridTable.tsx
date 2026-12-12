/**
 * The grid's table: the column tracks (the header cells — the menu / the
 * rename / the options' / the hide / show / the delete, the drag's
 * session, the seam's resize), the add-column's chip (the type's menu +
 * the create form), and the data rows over the grid's shared pointer
 * model (the cell / column selection — the native text selection over the
 * drag is suppressed). The header's per-column actions stand over
 * `use-grid-header-actions`, the tracks' stand: the committed / the
 * default's / the session's widths + the frozen group's sticky offsets.
 */
import { cn } from "../../shared/ui/cn";
import { AddColumnCell } from "./AddColumnCell";
import { FrozenShadowStrip } from "./FrozenShadowStrip";
import { GridRows } from "./GridRows";
import { HeaderCell } from "./HeaderCell";
import { HeaderResizeHandle } from "./HeaderResizeHandle";
import { DEFAULT_DATABASE_COLUMN_WIDTH_PX, GRID_CHROME_FRAME } from "./constants";
import type { GridTableProps } from "./models";
import { absentSystemRoles } from "./system-columns";
import { useDatabaseRowTrack } from "./use-database-row-track";
import { useGridColumnDrag } from "./use-grid-column-drag";
import { useGridFrozenShadow } from "./use-grid-frozen-shadow";
import { useGridHeaderActions } from "./use-grid-header-actions";
import { useGridHeaderResize } from "./use-grid-header-resize";
import { useGridSeamResize } from "./use-grid-seam-resize";
import { useSingleLineHeaderHeight } from "./use-single-line-header-height";

function GridTable({
  columns,
  allColumns,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  frozenCount = 0,
  onViewChange,
  data,
  rows,
  selectedCells,
  pasteRange,
  editingCell,
  setEditingCell,
  onCellPointerDown,
  booleanPressRef,
  pendingRowId,
  refTableData,
  filter,
  readOnly = false,
  headerHeight,
  rowHeight = "normal",
  onHeaderHeightChange,
  onHeaderHeightReset,
  tableRef,
  onTableKeyDown,
  onTablePaste,
  onTableContextMenu,
  onTableBlur,
  form,
  OptionsEditor,
  onDeleteColumn,
  convertColumn,
  scrollerRef,
}: GridTableProps) {
  const { resizePreview, onSeamPointerDown, onSeamPointerMove, onSeamPointerUp, onSeamPointerCancel } =
    useGridSeamResize({ columns, columnWidths, updateView: onViewChange });

  const { drag, onColumnPointerDown, onColumnPointerMove, onColumnPointerUp } = useGridColumnDrag({
    columns,
    allColumns,
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    updateView: onViewChange,
    tableRef,
  });

  // The header's per-column handlers (the menu / the rename / the
  // options' / the hide / show / the delete + the pointer's binding over
  // the drag / seam's sessions — the session's stand).
  const {
    columnMenu,
    columnMenuChange,
    columnRename,
    columnEditOptions,
    columnPinToggle,
    columnHide,
    columnShow,
    columnDelete,
    columnPointerDown,
    seamPointerDownAt,
    columnPointerUp,
  } = useGridHeaderActions({
    columns,
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    readOnly,
    data,
    form,
    updateView: onViewChange,
    onColumnPointerDown,
    onColumnPointerUp,
    onSeamPointerDown,
    onDeleteColumn,
  });

  const commitHeaderHeight = onHeaderHeightChange ?? (() => undefined);
  const { headerPreview, onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp, onHeaderPointerCancel } =
    useGridHeaderResize({ tableRef, headerHeight, onCommit: commitHeaderHeight });
  const headerRowHeight = headerPreview ?? headerHeight;
  const rowTrackPx = useDatabaseRowTrack(tableRef, rowHeight);
  const frozenShadow = useGridFrozenShadow(scrollerRef, tableRef);
  // The column tracks (the committed / the fixed default / the session's
  // locked width) — the frozen group's sticky left offsets accumulate over
  // them.
  const trackWidths = columns.map((_, index) => {
    const preview = resizePreview !== null ? resizePreview.widths[index] : undefined;
    return preview ?? columnWidths?.[index] ?? DEFAULT_DATABASE_COLUMN_WIDTH_PX;
  });
  const frozenLefts: number[] = [];
  let frozenWidth = 0;
  for (let index = 0; index < frozenCount; index += 1) {
    frozenLefts.push(frozenWidth);
    frozenWidth += trackWidths[index] ?? DEFAULT_DATABASE_COLUMN_WIDTH_PX;
  }
  // The stretch's stand: the name's wrap over the height's stand (the
  // single-line's auto height is the floor — no wrap over it). The
  // natural's stand is the live measurement's single-line's value
  // (the current's wrap's suppression over the read).
  const naturalHeaderHeight = useSingleLineHeaderHeight(tableRef);
  const headerWrap = headerRowHeight !== undefined && headerRowHeight > naturalHeaderHeight;
  // The system roles the schema does not carry (the add-column menu's
  // show entries; a role already in the wire stands as a plain column).
  const systemRoles = absentSystemRoles(allColumns);
  // The double-click's reset (the default height's return): the editable's
  // stand only (the read-only's modes' write path stands off).
  const resetHeaderHeight = (): void => {
    onHeaderHeightReset?.();
  };

  // The parting preview: the stationary columns' shift (px) over the live
  // drop index (the dragged column's own cells stand the pointer's dx).
  const dragFrom = drag === null ? -1 : columns.findIndex((entry) => entry.id === drag.id);
  const dragShiftOf = (index: number): number => {
    if (drag === null || drag.toIndex === null || index === dragFrom) return 0;
    const to = drag.toIndex;
    const shift = index < dragFrom ? (index >= to ? 1 : 0) : index - 1 < to ? -1 : 0;
    return shift * drag.startWidth;
  };

  return (
    <div className="relative w-max">
      {/* The frozen group's separator shadow (the one strip along the
          frozen edge over the header and the rows, gated by the horizontal
          scroll position). */}
      {frozenCount > 0 && (
        <FrozenShadowStrip visible={frozenShadow.visible} width={frozenWidth} height={frozenShadow.height} />
      )}
      <div
        ref={tableRef}
        data-slot="docblocks/database-table"
        data-header-wrap={headerWrap ? "true" : undefined}
        tabIndex={0}
        // The grid's pointer model stands the cell / column selection —
        // the native text selection over the drag is suppressed (the
        // editable inputs stand the explicit `select-text`).
        // The content width = the sum of the tracks: a wider table stands the
        // ScrollArea's horizontal scroll, a narrower one never stretches to
        // the container.
        className={cn(GRID_CHROME_FRAME, "grid w-max outline-none select-none")}
        onKeyDown={onTableKeyDown}
        onPaste={onTablePaste}
        onContextMenu={onTableContextMenu}
        onBlur={onTableBlur}
        // The fixed row track (the standard row height): every row —
        // over any column type mix — stands the one height (the header
        // stands its own row: the auto height, or the resized / the
        // committed one; the enum's trigger fits the content box, so a new
        // enum column grows no row). The multi-line's editor stands the
        // portaled layer (no track's shift).
        style={{
          gridTemplateRows: headerRowHeight !== undefined ? `${headerRowHeight}px` : "auto",
          gridAutoRows: rowHeight === "normal" ? "var(--docblocks-database-row-height)" : `${rowTrackPx}px`,
          gridTemplateColumns: `${trackWidths.map((width) => `${width}px`).join(" ")} 2.5rem`,
        }}
      >
        {columns.map((column, index) => (
          <HeaderCell
            key={column.id}
            readOnly={readOnly}
            column={column}
            colIndex={index}
            first={index === 0}
            frozen={index < frozenCount}
            frozenLeft={index < frozenCount ? frozenLefts[index] : undefined}
            resizing={resizePreview !== null && resizePreview.col === index}
            dragDx={drag !== null && drag.id === column.id ? drag.dx : dragShiftOf(index)}
            dragShifted={drag !== null && drag.id !== column.id}
            menuOpen={columnMenu === column.id}
            // The double-click's reset (the default height's return) — the
            // editable's stand (the block's attr / the section's value's
            // write target's parity over the handle's render's stand).
            onDoubleClickReset={!readOnly && onHeaderHeightReset !== undefined ? resetHeaderHeight : undefined}
            // The read-only stand (view / published): the column's menu
            // stands locked off (the rename / the options' / the
            // hide / show / the delete's paths stand no write).
            onMenuChange={readOnly ? () => undefined : columnMenuChange(column)}
            onRename={columnRename(column)}
            onEditOptions={columnEditOptions(column)}
            onConvert={convertColumn?.(column)}
            onPinToggle={columnPinToggle(column)}
            onHide={columnHide(column)}
            onShow={columnShow(column)}
            onDelete={columnDelete(column)}
            hidden={(hiddenColumns ?? []).includes(column.id)}
            onPointerDown={columnPointerDown(column)}
            onResizePointerDown={seamPointerDownAt(index)}
            onResizePointerMove={onSeamPointerMove}
            onResizePointerUp={onSeamPointerUp}
            onResizePointerCancel={onSeamPointerCancel}
            onPointerMove={onColumnPointerMove}
            onPointerUp={columnPointerUp(column)}
          />
        ))}
        {/* The handle stands only where a write target exists (the block's
          attr / the section's settings) — the read-only modes' height
          still applies. */}
        {!readOnly && onHeaderHeightChange !== undefined && (
          <HeaderResizeHandle
            resizing={headerPreview !== null}
            onDoubleClickReset={!readOnly && onHeaderHeightReset !== undefined ? resetHeaderHeight : undefined}
            onPointerDown={onHeaderPointerDown}
            onPointerMove={onHeaderPointerMove}
            onPointerUp={onHeaderPointerUp}
            onPointerCancel={onHeaderPointerCancel}
          />
        )}
        <AddColumnCell
          gridColumn={columns.length + 1}
          readOnly={readOnly}
          form={form}
          systemRoles={systemRoles}
          OptionsEditor={OptionsEditor}
        />
        <GridRows
          rows={rows}
          columns={columns}
          data={data}
          selectedCells={selectedCells}
          pasteRange={pasteRange}
          editingCell={editingCell}
          setEditingCell={setEditingCell}
          onCellPointerDown={onCellPointerDown}
          booleanPressRef={booleanPressRef}
          drag={drag}
          dragShiftOf={dragShiftOf}
          pendingRowId={pendingRowId}
          refTableData={refTableData}
          filter={filter}
          readOnly={readOnly}
          rowHeight={rowHeight}
          frozenCount={frozenCount}
          frozenLefts={frozenLefts}
        />
      </div>
    </div>
  );
}

export { GridTable };
export type { GridTableProps };
