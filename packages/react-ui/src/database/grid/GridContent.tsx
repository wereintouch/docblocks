/** One negotiated table session shared by the standalone and embedded grid renderers. */
import { useTranslation } from "react-i18next";

import { useMemo, useRef } from "react";

import { Card, CardContent } from "../../shared/ui/Card";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import { BoardPanel } from "../board/BoardPanel";
import type { BoardAnchorMemory } from "../board/use-board-anchor";
import type { DatabaseProjection } from "../bridge";
import { projectedFilter } from "../use-database-table";
import type { useGridSession } from "../views/use-grid-session";
import { DatabaseRangeMenu } from "./DatabaseRangeMenu";
import { DatabaseResizeHandle } from "./DatabaseResizeHandle";
import { GridEmptyState } from "./GridEmptyState";
import { GridErrorNote } from "./GridErrorNote";
import { GridBrokenCard, GridLoadingCard } from "./GridStateCards";
import { GridTable } from "./GridTable";
import { GridToolbar } from "./GridToolbar";
import { useGridConversion } from "./conversion";
import { resolveDatabaseHeaderHeight } from "./header-height";
import type { GridBodyProps } from "./models";
import { resolveDatabaseRowHeight } from "./row-height";
import { absentSystemRoles } from "./system-columns";
import { useColumnForm } from "./use-column-form";
import { useDatabaseBlockHeight } from "./use-database-block-height";
import { useFormulaFilters } from "./use-formula-filters";
import { type GridAnchorMemory, useGridAnchor } from "./use-grid-anchor";
import { useGridCellInteraction } from "./use-grid-cell-interaction";
import { useGridColumns } from "./use-grid-columns";
import { useGridPendingRow } from "./use-grid-pending-row";
import { useGridRefTables } from "./use-grid-ref-tables";
import { useGridViewChange } from "./use-grid-view-change";

function GridContent({
  blockId,
  session,
  bar,
  layout,
  viewport,
  expected,
  tableId,
  filter,
  sort,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  height,
  headerHeight,
  rowHeight,
  sectionHeaderHeight,
  getRowCount,
  onHeightChange,
  onHeaderHeightChange,
  onHeaderHeightReset,
  onViewChange,
  onFilterRepair = onViewChange,
  readColumnOrder,
  readView,
  readOnly = false,
}: GridBodyProps &
  Pick<ReturnType<typeof useGridSession>, "session" | "bar" | "layout"> & {
    expected?: DatabaseProjection;
    viewport?: { grid: GridAnchorMemory; board: BoardAnchorMemory };
  }) {
  const { i18n } = useTranslation("database");
  const { data, captureTail, bridge, reversible } = session;
  const board = layout?.config.kind === "kanban";
  const sectionRowCount = getRowCount?.(tableId);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const { refTableData, OptionsEditor } = useGridRefTables(
    bridge,
    data.phase === "ready" ? data.table?.columns : undefined,
    expected
  );

  const viewSession = useMemo(() => ({ blockId, bridge, tableId }), [blockId, bridge, tableId]);
  const updateView = useGridViewChange({ blockId, bridge, tableId, readOnly: readOnly && !bar, onViewChange });
  const repair = useGridViewChange({ blockId, bridge, tableId, readOnly, onViewChange: onFilterRepair });
  const beginTypeChange = useFormulaFilters({
    schemaRevision: data.schemaRevision,
    captureTail,
    readOnly,
    readView,
    onViewChange: repair,
  });
  const form = useColumnForm({ bridge, tableId, data, refTableData, readColumnOrder, onViewChange: updateView });

  const {
    columns,
    frozenCount,
    effectiveFilter: storedFilter,
    effectiveSort,
    deleteColumn,
  } = useGridColumns({
    schemaColumns: data.table?.columns,
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    filter,
    sort,
    onViewChange: updateView,
    readView,
    readOnly,
    viewSession,
    removeColumn: (columnId) => data.deleteColumn(columnId),
    normalizedView: bar || data.table === null ? undefined : data.normalizedView,
  });

  const effectiveFilter = useMemo(
    () => (expected && storedFilter && data.table ? projectedFilter(storedFilter, data.table.columns) : storedFilter),
    [expected, storedFilter, data.table]
  );
  const resolvedHeaderHeight = resolveDatabaseHeaderHeight(headerHeight, sectionHeaderHeight);
  const resolvedRowHeight = resolveDatabaseRowHeight(rowHeight);
  const blockHeight = useDatabaseBlockHeight({
    enabled: blockId !== undefined && onHeightChange !== undefined,
    ready: data.phase === "ready",
    height,
    headerHeight: resolvedHeaderHeight,
    cardRef,
    tableRef,
    scrollerRef,
    onCommit: onHeightChange,
  });

  const pendingRow =
    data.pendingRow !== null && !data.rows.some((row) => row.rowId === data.pendingRow?.rowId) ? data.pendingRow : null;
  const rows = pendingRow === null ? data.rows : [...data.rows, pendingRow];

  const cellContext = { tableId, refTableData, rows, columns, locale: i18n.language, data, tableRef, readOnly };
  const interaction = useGridCellInteraction(cellContext);
  const ready = !board && data.phase === "ready";
  useGridAnchor({ scrollerRef, tableRef, memory: viewport?.grid, ready, ...interaction });
  const { selectCell, setEditingCell, rangeMenu } = interaction;

  const conversion = useGridConversion({ session, tableId, readView, tableRef, selectCell, beginTypeChange });
  const { pendingRowId, onTableBlur } = useGridPendingRow({ pendingRow, data, columns, tableRef, setEditingCell });

  if (data.phase === "loading") {
    return <GridLoadingCard blockId={blockId} />;
  }

  if (data.phase === "broken" || data.table === null) {
    const invalidFilter =
      !!expected && !!filter && (data.errorCode === "invalid_filter" || data.errorCode === "invalid_operator");
    return (
      <GridBrokenCard
        blockId={blockId}
        tableId={tableId}
        error={data.error}
        onRetry={data.retry}
        pending={reversible.busy}
        checkStatus={reversible.checkStatus}
        invalidFilter={invalidFilter}
        onClearFilter={
          invalidFilter && !readOnly ? () => updateView({ filter: { logic: "and", conditions: [] } }) : undefined
        }
      />
    );
  }

  return (
    <Card
      ref={cardRef}
      data-slot="docblocks/block"
      data-block-type="database"
      data-block-id={blockId}
      data-state="ready"
      contentEditable={false}
      style={
        board ? { height: blockHeight.currentHeight ?? (blockId ? 480 : "100%"), minHeight: 320 } : blockHeight.style
      }
      className="
        group relative my-(--docblocks-block-spacing) flex min-h-0 flex-1 flex-col rounded-(--docblocks-radius)
        border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) outline-none
      "
    >
      <CardContent
        data-slot="docblocks/database"
        className="flex min-h-0 flex-1 flex-col gap-(--docblocks-block-spacing) p-(--docblocks-block-spacing)"
      >
        {bar}
        <GridToolbar
          namedViews={!!bar}
          board={board}
          tableId={tableId}
          table={data.table}
          data={data}
          totalRows={sectionRowCount}
          filter={effectiveFilter}
          sort={effectiveSort}
          sortSupported={data.capabilities.includes("serverSort")}
          columnOrder={columnOrder}
          hiddenColumns={hiddenColumns}
          columnWidths={columnWidths}
          frozenColumns={frozenColumns}
          rowHeight={resolvedRowHeight}
          onViewChange={updateView}
          readView={readView}
          beginTypeChange={beginTypeChange}
          reversible={reversible}
          refTableData={refTableData}
          showName={blockId !== undefined}
          readOnly={readOnly}
        />
        {layout && (
          <BoardPanel
            {...layout}
            memory={viewport?.board}
            tableId={tableId}
            session={session}
            columns={data.table.columns}
            refs={refTableData}
            readOnly={readOnly}
          />
        )}
        {board ? null : data.table.columns.length === 0 ? (
          <GridEmptyState
            form={form}
            systemRoles={absentSystemRoles(data.table.columns)}
            OptionsEditor={OptionsEditor}
            readOnly={readOnly}
          />
        ) : (
          <ScrollArea ref={scrollerRef} data-slot="docblocks/database-grid" className="min-h-0 flex-1">
            <GridTable
              columns={columns}
              allColumns={data.table.columns}
              columnOrder={columnOrder}
              hiddenColumns={hiddenColumns}
              columnWidths={columnWidths}
              frozenColumns={frozenColumns}
              frozenCount={frozenCount}
              onViewChange={updateView}
              data={data}
              rows={rows}
              selectedCells={interaction.selectedCells}
              pasteRange={interaction.pasteRange}
              editingCell={interaction.editingCell}
              setEditingCell={setEditingCell}
              onCellPointerDown={interaction.onCellPointerDown}
              booleanPressRef={interaction.booleanPressRef}
              pendingRowId={pendingRowId}
              refTableData={refTableData}
              filter={effectiveFilter}
              readOnly={readOnly}
              headerHeight={resolvedHeaderHeight}
              rowHeight={resolvedRowHeight}
              onHeaderHeightChange={onHeaderHeightChange}
              onHeaderHeightReset={onHeaderHeightReset}
              tableRef={tableRef}
              scrollerRef={scrollerRef}
              onTableKeyDown={interaction.onTableKeyDown}
              onTablePaste={interaction.onTablePaste}
              onTableContextMenu={rangeMenu.onTableContextMenu}
              onTableBlur={onTableBlur}
              form={form}
              OptionsEditor={OptionsEditor}
              onDeleteColumn={deleteColumn}
              convertColumn={conversion.openFor}
            />
          </ScrollArea>
        )}
      </CardContent>
      {conversion.dialog}
      <GridErrorNote error={data.error} code={data.errorCode} onRetry={reversible.busy ? undefined : data.retry} />
      <DatabaseRangeMenu
        anchor={rangeMenu.anchor}
        onOpenChange={rangeMenu.onOpenChange}
        onClear={rangeMenu.clearRange}
        onDelete={rangeMenu.deleteRows}
      />
      {blockId !== undefined && onHeightChange !== undefined && !readOnly && (
        <DatabaseResizeHandle
          height={blockHeight.currentHeight}
          minHeight={blockHeight.minHeight}
          onPointerDown={blockHeight.onPointerDown}
          onPointerMove={blockHeight.onPointerMove}
          onPointerUp={blockHeight.onPointerUp}
          onPointerCancel={blockHeight.onPointerCancel}
          onKeyDown={blockHeight.onKeyDown}
        />
      )}
    </Card>
  );
}

export { GridContent };
