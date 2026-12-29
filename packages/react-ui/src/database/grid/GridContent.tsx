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
import { GridFormulaProvider } from "./GridFormulaProvider";
import { GridBrokenCard, GridLoadingCard } from "./GridStateCards";
import { GridSummaryFooter } from "./GridSummaryFooter";
import { GridTable } from "./GridTable";
import { GridToolbar } from "./GridToolbar";
import { useGridConversion } from "./conversion";
import { resolveDatabaseHeaderHeight } from "./header-height";
import { LinkedRowProvider } from "./linked-row-context";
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

function GridContent(
  props: GridBodyProps &
    Pick<ReturnType<typeof useGridSession>, "session" | "bar" | "layout" | "viewId"> & {
      expected?: DatabaseProjection;
      viewport?: { grid: GridAnchorMemory; board: BoardAnchorMemory };
    }
) {
  const { blockId, session, bar, layout, viewport, expected, tableId, viewId } = props;
  const { filter, sort, summaries, columnOrder, hiddenColumns, columnWidths, frozenColumns } = props;
  const { height, headerHeight, rowHeight, sectionHeaderHeight, getRowCount, onHeightChange } = props;
  const { onHeaderHeightChange, onHeaderHeightReset, readColumnOrder, readView } = props;
  const { onViewChange, onFilterRepair = onViewChange, readOnly = false, lockView: locked } = props;
  const { i18n } = useTranslation("database");
  const { data, captureTail, bridge, reversible } = session;
  const lockView = !!locked || (readOnly && !bar);
  const board = layout?.config.kind === "kanban";
  const sectionRowCount = getRowCount?.(tableId);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const schema = data.phase === "ready" ? data.table?.columns : undefined;
  const { refTableData, OptionsEditor } = useGridRefTables(bridge, schema, expected);

  const viewSession = useMemo(() => ({ blockId, bridge, tableId, viewId }), [blockId, bridge, tableId, viewId]);
  const updateView = useGridViewChange({ blockId, bridge, tableId, readOnly: lockView, onViewChange });
  const repairScope = { blockId, bridge, tableId, readOnly: readOnly || lockView };
  const repair = useGridViewChange({ ...repairScope, onViewChange: onFilterRepair });
  const columnRepair = props.onColumnRepair ?? onViewChange;
  const repairColumns = useGridViewChange({ ...viewSession, readOnly: lockView, onViewChange: columnRepair });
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
    effectiveSummaries,
    deleteColumn,
  } = useGridColumns({
    schemaColumns: data.table?.columns,
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    filter,
    sort,
    summaries,
    onViewChange: repairColumns,
    readView,
    // A named view can still restore a draft after data editing is revoked.
    readOnly: props.onColumnRepair ? lockView : readOnly,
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
    ready: !board && data.phase === "ready",
    height,
    headerHeight: resolvedHeaderHeight,
    cardRef,
    tableRef,
    scrollerRef,
    onCommit: onHeightChange,
  });

  const pendingRow =
    !board && data.pendingRow !== null && !data.rows.some((row) => row.rowId === data.pendingRow?.rowId)
      ? data.pendingRow
      : null;
  const rows = pendingRow === null ? data.rows : [...data.rows, pendingRow];

  const cellContext = { tableId, refTableData, rows, columns, locale: i18n.language, data, tableRef, readOnly };
  const { rangeMenu, ...interaction } = useGridCellInteraction(cellContext);
  const ready = !board && data.phase === "ready" && !session.refreshing;
  useGridAnchor({ scrollerRef, tableRef, memory: viewport?.grid, ready, rows, columns, ...interaction });
  const { selectCell, setEditingCell } = interaction;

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
          invalidFilter && !lockView ? () => updateView({ filter: { logic: "and", conditions: [] } }) : undefined
        }
      />
    );
  }

  const footer = (
    <GridSummaryFooter
      columns={columns}
      frozenCount={frozenCount}
      tableId={tableId}
      session={session}
      summaries={effectiveSummaries}
      onChange={lockView ? undefined : updateView}
    />
  );
  const formulaContext = { tableId, columns: data.table.columns, readView, beginTypeChange, run: reversible.run };
  const shared = {
    columnOrder,
    hiddenColumns,
    columnWidths,
    frozenColumns,
    data,
    refTableData,
    readOnly,
    filter: effectiveFilter,
    onViewChange: updateView,
    rowHeight: resolvedRowHeight,
  };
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
        group relative my-(--docblocks-block-spacing) flex min-h-0 flex-1 flex-col gap-0 rounded-(--docblocks-radius)
        border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) py-0 outline-none
      "
    >
      <LinkedRowProvider bridge={bridge} expected={expected} refs={refTableData}>
        <CardContent
          data-slot="docblocks/database"
          className="flex min-h-0 flex-1 flex-col gap-1 p-1.5"
          inert={session.refreshing}
          aria-busy={session.refreshing}
        >
          {!layout && bar}
          <GridToolbar
            namedViews={!!bar && !blockId}
            lockView={lockView}
            board={board}
            tableId={tableId}
            table={data.table}
            {...shared}
            totalRows={sectionRowCount}
            sort={effectiveSort}
            sortSupported={data.capabilities.includes("serverSort")}
            reversible={reversible}
            showName={blockId !== undefined}
          />
          {layout && (
            <BoardPanel
              {...layout}
              bar={bar}
              memory={viewport?.board}
              tableId={tableId}
              session={session}
              columns={data.table.columns}
              refs={refTableData}
              readOnly={readOnly}
            />
          )}
          <GridFormulaProvider
            editor={
              !readOnly && data.formulas && data.schemaRevision !== null
                ? { ...formulaContext, formulas: data.formulas, schemaRevision: data.schemaRevision }
                : undefined
            }
          >
            {board ? null : data.table.columns.length === 0 ? (
              <GridEmptyState
                form={form}
                systemRoles={absentSystemRoles(data.table.columns)}
                OptionsEditor={OptionsEditor}
                readOnly={readOnly}
              />
            ) : (
              <ScrollArea
                ref={scrollerRef}
                data-slot="docblocks/database-grid"
                className="min-h-0 flex-1 [overflow-anchor:none]"
              >
                <GridTable
                  footer={footer}
                  cards={session.cards}
                  lockView={blockId ? lockView : readOnly}
                  sorted={!!effectiveSort?.length}
                  columns={columns}
                  allColumns={data.table.columns}
                  {...shared}
                  frozenCount={frozenCount}
                  rows={rows}
                  {...interaction}
                  pendingRowId={pendingRowId}
                  headerHeight={resolvedHeaderHeight}
                  onHeaderHeightChange={onHeaderHeightChange}
                  onHeaderHeightReset={onHeaderHeightReset}
                  tableRef={tableRef}
                  scrollerRef={scrollerRef}
                  onTableContextMenu={rangeMenu.onTableContextMenu}
                  onTableBlur={onTableBlur}
                  form={form}
                  OptionsEditor={OptionsEditor}
                  onDeleteColumn={deleteColumn}
                  columnDeleteDisabled={props.columnDeleteDisabled}
                  convertColumn={conversion.openFor}
                />
              </ScrollArea>
            )}
          </GridFormulaProvider>
        </CardContent>
      </LinkedRowProvider>
      {conversion.dialog}
      <GridErrorNote error={data.error} code={data.errorCode} onRetry={reversible.busy ? undefined : data.retry} />
      <DatabaseRangeMenu
        anchor={rangeMenu.anchor}
        onOpenChange={rangeMenu.onOpenChange}
        onClear={rangeMenu.clearRange}
        onDelete={rangeMenu.deleteRows}
      />
      {blockId !== undefined && onHeightChange !== undefined && !readOnly && (
        <DatabaseResizeHandle {...blockHeight} height={blockHeight.currentHeight} />
      )}
    </Card>
  );
}

export { GridContent };
