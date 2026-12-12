/** The grid's body: the toolbar (the display name, the count, the
 * undo/redo, the filter popover), the column tracks (the header cells,
 * the add-column chip + the create form (the name input + the
 * type-specific attributes)), the data rows and the cell selection / the
 * column drag / the column resize sessions. The sessions' stands: the
 * ref tables' data over `use-grid-ref-tables`, the columns' view wiring
 * over `use-grid-columns`, the form's state over `use-column-form` (+
 * the create / edit commits), the toolbar over `GridToolbar`, the table
 * over `GridTable` (+ `GridRows`), the pending row's lifecycle over
 * `use-grid-pending-row`, the state's surfaces over `GridStateCards`.
 */
import { useTranslation } from "react-i18next";

import { useMemo, useRef } from "react";

import { Card, CardContent } from "../../shared/ui/Card";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import { BridgeError } from "../bridge";
import type { DatabaseProjection } from "../bridge";
import { projectedFilter, useDatabaseTableSession } from "../use-database-table";
import { DatabaseRangeMenu } from "./DatabaseRangeMenu";
import { DatabaseResizeHandle } from "./DatabaseResizeHandle";
import { GridEmptyState } from "./GridEmptyState";
import { GridErrorNote } from "./GridErrorNote";
import { GridBrokenCard, GridLoadingCard } from "./GridStateCards";
import { GridTable } from "./GridTable";
import { GridToolbar } from "./GridToolbar";
import { resolveDatabaseHeaderHeight } from "./header-height";
import type { GridBodyProps } from "./models";
import { resolveDatabaseRowHeight } from "./row-height";
import { absentSystemRoles } from "./system-columns";
import { useColumnForm } from "./use-column-form";
import { useDatabaseBlockHeight } from "./use-database-block-height";
import { useFormulaFilters } from "./use-formula-filters";
import { useGridCellInteraction } from "./use-grid-cell-interaction";
import { useGridColumns } from "./use-grid-columns";
import { useGridPendingRow } from "./use-grid-pending-row";
import { useGridProjection } from "./use-grid-projection";
import { useGridRefTables } from "./use-grid-ref-tables";
import { useGridViewChange } from "./use-grid-view-change";

function GridBody(props: GridBodyProps) {
  const { result, retry, expected } = useGridProjection(props.bridge, props.projection);
  if (!result) return <GridLoadingCard blockId={props.blockId} />;
  if (result instanceof BridgeError) {
    return <GridBrokenCard blockId={props.blockId} tableId={props.tableId} error={result.message} onRetry={retry} />;
  }
  return <GridSession {...props} bridge={result} expected={expected} />;
}

function GridSession({
  blockId,
  bridge: source,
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
  readColumnOrder,
  readView,
  readOnly = false,
}: GridBodyProps & { expected?: DatabaseProjection }) {
  const { i18n } = useTranslation("database");
  const { data, captureTail, bridge } = useDatabaseTableSession(source, tableId, filter, sort, expected);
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
  const updateView = useGridViewChange({ blockId, bridge, tableId, readOnly, onViewChange });
  const beginTypeChange = useFormulaFilters({
    schemaRevision: data.schemaRevision,
    captureTail,
    readOnly,
    readView,
    onViewChange: updateView,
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
    normalizedView: data.table === null ? undefined : data.normalizedView,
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

  // The inserted row's temporary visibility (the `pendingRow` over the
  // filtered page's rows).
  const pendingRow =
    data.pendingRow !== null && !data.rows.some((row) => row.rowId === data.pendingRow?.rowId) ? data.pendingRow : null;
  const rows = pendingRow === null ? data.rows : [...data.rows, pendingRow];

  const {
    editingCell,
    setEditingCell,
    pasteRange,
    selectedCells,
    booleanPressRef,
    onCellPointerDown,
    onTableKeyDown,
    onTablePaste,
    rangeMenu,
  } = useGridCellInteraction({ tableId, refTableData, rows, columns, locale: i18n.language, data, tableRef, readOnly });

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
      // The island's boundary (the span model): the grid's cell editables
      // sit behind this non-editable wrapper (the browser focuses the
      // cell's own inner, the cell's keys stand their own handlers) and
      // the chrome (the toolbar, the headers) stands no native selection
      // gesture over the shared editable.
      contentEditable={false}
      style={blockHeight.style}
      className="
        group relative my-(--docblocks-block-spacing) flex min-h-0 flex-1 flex-col rounded-(--docblocks-radius)
        border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) outline-none
      "
    >
      <CardContent
        data-slot="docblocks/database"
        className="flex min-h-0 flex-1 flex-col gap-(--docblocks-block-spacing) p-(--docblocks-block-spacing)"
      >
        <GridToolbar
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
          refTableData={refTableData}
          showName={blockId !== undefined}
          readOnly={readOnly}
        />
        {data.table.columns.length === 0 ? (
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
              selectedCells={selectedCells}
              pasteRange={pasteRange}
              editingCell={editingCell}
              setEditingCell={setEditingCell}
              onCellPointerDown={onCellPointerDown}
              booleanPressRef={booleanPressRef}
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
              onTableKeyDown={onTableKeyDown}
              onTablePaste={onTablePaste}
              onTableContextMenu={rangeMenu.onTableContextMenu}
              onTableBlur={onTableBlur}
              form={form}
              OptionsEditor={OptionsEditor}
              onDeleteColumn={deleteColumn}
            />
          </ScrollArea>
        )}
      </CardContent>
      {/* The transient failures' surface (the write / the read's refusal):
          an overlay, so the grid's layout stands untouched. The retry's
          stand re-reads the page (the re-mutation's stand is absent). */}
      <GridErrorNote error={data.error} code={data.errorCode} onRetry={data.retry} />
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

export { GridBody };
