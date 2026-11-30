/**
 * A table: one <tr> per row block, one <td> per cell; each cell renders
 * its flat content sequence (a page context) through the flat sequence
 * renderer, so a paragraph cell is editable via the text block path. An
 * EMPTY cell renders the activation layer (a local editable that holds the
 * caret without writing to the doc; the first input materializes the
 * paragraph) instead of a child paragraph — an empty cell has no data.
 *
 * Layout: the width is the sum of the column widths (the `columnWidths`
 * attr; an absent entry falls back to the default) under `table-fixed`; a
 * wider-than-the-page table scrolls horizontally. A widthless table (no
 * stored widths — the import / the paste's stand) auto-sizes: the columns
 * stand the header text (the minimum's floor) over the container's content
 * width (`use-table-auto-widths` — no doc write; the first seam gesture
 * materializes the layout). The cell background is the column color over
 * the row color (the column wins).
 *
 * The chrome stands over the gesture modules: the handles' reorder drag +
 * the menu (`TableHandles` + `use-table-handle-drag` +
 * `use-table-handle-actions`), the seams' resize + the add-column chip
 * (`TableSeams` + `use-table-seam-resize`), the frame's add-row chip / the
 * size's stand / the cell's right-click menu (`TableFrameChrome`), the
 * add chips' multi drag + the click-guard (`use-table-add-chips`), the
 * cell menu's gesture + commands (`use-table-cell-menu`); the drag
 * preview's math over `table-drag-transforms`, the live DOM's metrics
 * over `use-table-metrics`.
 */
import { useRef, useState } from "react";

import { DEFAULT_TABLE_COLUMN_WIDTH } from "docblocks-core";
import type { BlockId, TableBlock as TableBlockType } from "docblocks-core";

import { useEditorContext } from "../../editor-provider";
import { BlockContext, useBlockContextValue } from "../../shared/providers/block-context";
import { useFormatPalette } from "../../shared/providers/format-palette-context";
import { TableFrameChrome } from "./TableFrameChrome";
import { TableHandles } from "./TableHandles";
import { TableRow } from "./TableRow";
import { TableSeams } from "./TableSeams";
import { EMPTY_IDS, TABLE_ELEMENT_QUERY } from "./constants";
import type { AddChipSession, ColumnResizeSession, HandleKind, TableHandleSession } from "./models";
import { columnCentersOf, columnDragTransformOf, rowDragTransformOf, seamXsOf } from "./table-drag-transforms";
import { TableCellRangeContext } from "./table-range-context";
import { useTableAddChips } from "./use-table-add-chips";
import { useTableAutoWidths } from "./use-table-auto-widths";
import { useTableCellMenu } from "./use-table-cell-menu";
import { useTableCellRangeWiring } from "./use-table-cell-range";
import { useTableHandleActions } from "./use-table-handle-actions";
import { useTableHandleDrag } from "./use-table-handle-drag";
import { useTableHover } from "./use-table-hover";
import { useTableMetrics } from "./use-table-metrics";
import { useTableRegions } from "./use-table-regions";
import { useTableSeamResize } from "./use-table-seam-resize";
import { useTableStructureGuard } from "./use-table-structure-guard";

function TableBlock({ id, block }: { id: BlockId; block: TableBlockType }) {
  const { doc, viewMode, store } = useEditorContext();
  const palette = useFormatPalette();
  const rows = block.children ?? EMPTY_IDS;
  const contextValue = useBlockContextValue(id, rows, "table");
  // The doc's column widths and the rendered ones (the resize drag's live
  // preview overrides the dragged column locally — no wire traffic until
  // the release commits the width).
  const docWidths = Array.from(
    { length: block.columnOrder.length },
    (_, index) => block.attrs?.columnWidths?.[index] ?? DEFAULT_TABLE_COLUMN_WIDTH
  );
  const frameRef = useRef<HTMLDivElement | null>(null);
  // The auto-sized widths (the widthless table's stand — the header text
  // over the container's content width; null over an explicit-widths table
  // or the unmeasured stand — the doc's widths stand there).
  const autoWidths = useTableAutoWidths({ store, id, block, rootRef: frameRef });
  const baseWidths = autoWidths ?? docWidths;
  // The column-seam's resize session (shared with the add chip's + the
  // handle's guards — a press starts at most one session at a time).
  const resizeSessionRef = useRef<ColumnResizeSession | null>(null);
  const { resizePreview, onSeamPointerDown, onSeamPointerMove, onSeamPointerUp, onSeamPointerCancel, onSeamKeyDown } =
    useTableSeamResize({ widths: baseWidths, doc, id, resizeSessionRef });
  const widths =
    resizePreview !== null
      ? baseWidths.map((width, i) => (i === resizePreview.col - 1 ? resizePreview.width : width))
      : baseWidths;
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<{ kind: HandleKind; index: number } | null>(null);
  const sessionRef = useRef<TableHandleSession | null>(null);
  // The add chip's drag session + the live count's preview (positive = the
  // ghost rows / columns, negative = the dimmed last ones) — view state:
  // the doc stands the commit on the release only.
  const addSessionRef = useRef<AddChipSession | null>(null);
  const [addPreview, setAddPreview] = useState<{ kind: HandleKind; count: number } | null>(null);
  // The click that follows the drag's release (the pointer capture keeps
  // the click on the chip): the chip's onClick skips it (the visual stood
  // the drag's outcome — the multi-commit or the no-op — either way the
  // click must not insert a stray one).
  const addDragClickRef = useRef(false);

  const { rowButtonLeft, rowMetrics, tableHeight, ghostRowHeight } = useTableMetrics({
    scrollRef,
    tableWidth,
    rows,
  });

  const {
    insertTableColumn,
    insertTableRow,
    onAddChipPointerDown,
    onAddChipPointerMove,
    onAddChipPointerUp,
    onAddChipPointerCancel,
  } = useTableAddChips({
    rowHeights: rowMetrics.map((row) => row.height),
    columnWidths: widths,
    addSessionRef,
    sessionRef,
    resizeSessionRef,
    addDragClickRef,
    setAddPreview,
    doc,
    rows,
    block,
    id,
  });

  // The table element (the live DOM — the commit and the hover math read it).
  const tableEl = () => scrollRef.current?.querySelector<HTMLTableElement>(TABLE_ELEMENT_QUERY) ?? null;

  // The pointer hover's grid coordinate (the handle zones read it).
  const { hover, onContentPointerMove, setHover } = useTableHover({ doc, tableId: id });

  const { preview, onHandlePointerDown, onHandlePointerMove, onHandlePointerUp, onHandlePointerCancel } =
    useTableHandleDrag({ sessionRef, setHover, setMenu, tableEl, doc, rows, block, widths: baseWidths, id });

  // The cell range's grip session (the merge / split gesture's stand).
  const { rangeHandlers } = useTableCellRangeWiring({ doc, tableId: id, tableEl });

  const cellMenu = useTableCellMenu({ doc, tableId: id, viewMode, frameRef });

  const { onColumnHandleAction, onColumnHandleColor, onRowHandleAction, onRowHandleColor } = useTableHandleActions({
    doc,
    rows,
    tableBlockId: id,
    setMenu,
    scrollRef,
  });

  // The column handles' horizontal centers (the widths are the layout
  // source — no DOM measurement for the columns) + the column seams' x.
  const columnCenters = columnCentersOf(widths);
  const seamXs = seamXsOf(widths);
  // The regions' chrome stands (no reorder handle over a spanned column / row).
  const { lockedColumns, lockedRows } = useTableRegions({ doc, tableId: id });

  // The open menu's structural guard (a concurrent restructure closes it).
  const closeMenuRef = (): void => setMenu(null);
  useTableStructureGuard(`${block.columnOrder.length}:${rows.join(",")}`, menu !== null, closeMenuRef);

  const columnTransforms = widths.map((_, index) => columnDragTransformOf(preview, index));

  const clearHover = () => setHover(null);
  const closeMenu = (open: boolean) => {
    if (!open) setMenu(null);
  };
  // The handle's keyboard open (the Enter / Space): the controlled state
  // stand — the pointer's open stands the drag hook's release.
  const openHandleMenu = (kind: HandleKind) => (index: number) => () => setMenu({ kind, index });

  return (
    <div
      ref={frameRef}
      data-slot="docblocks/table-scroll"
      // The island's boundary: the cell's editables sit behind this
      // non-editable wrapper (the browser focuses the cell's own inner,
      // the cell's keys stand their own handlers) and the table's chrome
      // is out of the page's editable flow.
      contentEditable={false}
      className="group relative my-(--docblocks-block-spacing)"
    >
      <div ref={scrollRef} className="scrollbar-thin [scrollbar-color:var(--border)_transparent] overflow-x-auto">
        <div className="relative w-max pt-5 pl-5" onPointerMove={onContentPointerMove} onPointerLeave={clearHover}>
          <table
            data-slot="docblocks/table"
            data-block-type="table"
            data-block-id={id}
            className="relative m-0 table-fixed border-collapse"
            style={{ width: tableWidth }}
            onContextMenu={cellMenu.onTableContextMenu}
          >
            <colgroup>
              {widths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <tbody>
              <TableCellRangeContext.Provider value={rangeHandlers}>
                <BlockContext.Provider value={contextValue}>
                  {rows.map((rowId, rowIndex) => (
                    <TableRow
                      key={rowId}
                      id={rowId}
                      rowTransform={rowDragTransformOf(preview, rowIndex)}
                      columnTransforms={columnTransforms}
                      dimmed={
                        addPreview !== null &&
                        addPreview.kind === "row" &&
                        addPreview.count < 0 &&
                        rowIndex >= rows.length + addPreview.count
                      }
                    />
                  ))}
                  {addPreview !== null && addPreview.kind === "row" && addPreview.count > 0
                    ? Array.from({ length: addPreview.count }, (_, i) => (
                        <tr key={`ghost-row-${i}`} aria-hidden data-slot="docblocks/table-ghost-row">
                          <td
                            colSpan={block.columnOrder.length}
                            className="
                              border-(length:--docblocks-table-border-width) border-dashed
                              border-(--docblocks-table-border-color) bg-muted/40
                            "
                            style={{ height: ghostRowHeight }}
                          />
                        </tr>
                      ))
                    : null}
                </BlockContext.Provider>
              </TableCellRangeContext.Provider>
            </tbody>
          </table>
          {/* The read-only stand (view / published): the table's editing
              chrome (the handles, the seams, the add chips, the cell's
              context menu) stands no stand — the grid stands read-only. */}
          {!viewMode && (
            <>
              <TableHandles
                lockedColumns={lockedColumns}
                lockedRows={lockedRows}
                tableId={id}
                widths={widths}
                rows={rows}
                rowMetrics={rowMetrics}
                hover={hover}
                menu={menu}
                preview={preview}
                columnCenters={columnCenters}
                onHandlePointerDown={onHandlePointerDown}
                onHandlePointerMove={onHandlePointerMove}
                onHandlePointerUp={onHandlePointerUp}
                onHandlePointerCancel={onHandlePointerCancel}
                openHandleMenu={openHandleMenu}
                onMenuOpenChange={closeMenu}
                onColumnHandleAction={onColumnHandleAction}
                onRowHandleAction={onRowHandleAction}
                onColumnHandleColor={onColumnHandleColor}
                onRowHandleColor={onRowHandleColor}
                palette={palette}
              />
              <TableSeams
                widths={widths}
                tableWidth={tableWidth}
                tableHeight={tableHeight}
                seamXs={seamXs}
                resizePreview={resizePreview}
                addPreview={addPreview}
                onSeamPointerDown={onSeamPointerDown}
                onSeamPointerMove={onSeamPointerMove}
                onSeamPointerUp={onSeamPointerUp}
                onSeamPointerCancel={onSeamPointerCancel}
                onSeamKeyDown={onSeamKeyDown}
                onAddChipPointerDown={onAddChipPointerDown}
                onAddChipPointerMove={onAddChipPointerMove}
                onAddChipPointerUp={onAddChipPointerUp}
                onAddChipPointerCancel={onAddChipPointerCancel}
                insertTableColumn={insertTableColumn}
              />
            </>
          )}
        </div>
      </div>
      <TableFrameChrome
        viewMode={viewMode}
        insertTableRow={insertTableRow}
        onAddChipPointerDown={onAddChipPointerDown}
        onAddChipPointerMove={onAddChipPointerMove}
        onAddChipPointerUp={onAddChipPointerUp}
        onAddChipPointerCancel={onAddChipPointerCancel}
        rowButtonLeft={rowButtonLeft}
        addPreview={addPreview}
        tableWidth={tableWidth}
        rowMetrics={rowMetrics}
        columnCount={block.columnOrder.length}
        rowCount={rows.length}
        cellMenu={cellMenu}
      />
    </div>
  );
}

export { TableBlock };
