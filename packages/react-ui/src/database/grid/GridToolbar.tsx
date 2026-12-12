/**
 * The grid's toolbar: the table's display name (the bridge's table name —
 * the name is the table's attribute, every block over the tableId stands
 * it live; the rename's entry stands off over the read-only / the
 * standalone's stands), the row count, the grid undo/redo (the bridge's
 * forward-only history — the doc-undo does not cover the table rows), the
 * column manager, and the filter popover (the draft stands the apply's
 * press — the close stands no write).
 */
import { useTranslation } from "react-i18next";

import { useState } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import { Button } from "../../shared/ui/Button";
import { InlineEditInput } from "../../shared/ui/InlineEditInput";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import type { BridgeTableDescription } from "../bridge";
import { FilterBuilder, emptyFilter, filterIsComplete } from "../filter-builder";
import { useDatabaseTable } from "../use-database-table";
import type { FormulaParserField } from "../formula";
import { ColumnManager } from "./ColumnManager";
import { FormulaEditor, exprToText } from "./FormulaEditor";
import { GridHistoryButtons } from "./GridHistoryButtons";
import { GridRowCount } from "./GridRowCount";
import { GridRowHeightMenu } from "./GridRowHeightMenu";
import { GridSortMenu } from "./GridSortMenu";
import { GRID_CHROME_FRAME } from "./constants";
import type { DatabaseRowHeight } from "./row-height";
import type { RefTableDataMap } from "./use-ref-tables";

interface GridToolbarProps {
  tableId: string;
  table: BridgeTableDescription;
  data: ReturnType<typeof useDatabaseTable>;
  /** The consumer's authoritative total; absent = the loaded row count. */
  totalRows?: number;
  filter?: DatabaseFilterPayload;
  /** The row sort (the view attr). */
  sort?: DatabaseSortKey[];
  /** The bridge's `serverSort` capability (the sort control's gate). */
  sortSupported?: boolean;
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  /** The resolved row-height preset (the block's `rowHeight` attr over the
   *  normal fallback). */
  rowHeight?: DatabaseRowHeight;
  onViewChange: (patch: Record<string, unknown>) => void;
  refTableData: RefTableDataMap;
  /** The name's display stand (the standalone's stand is off — the
   *  consumer's heading stands the name). */
  showName: boolean;
  /** The read-only stand (the view / published's modes). */
  readOnly?: boolean;
}

// The formula editor's field's candidates (the plain scalar columns — the
// reference / the system's / the computed's columns take no field's ref).
const FORMULA_FIELD_TYPES: ReadonlySet<string> = new Set(["text", "integer", "numeric", "boolean", "date", "timestamptz"]);

function GridToolbar({
  tableId,
  table,
  data,
  totalRows,
  filter,
  sort,
  sortSupported = true,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  rowHeight = "normal",
  onViewChange,
  refTableData,
  showName,
  readOnly = false,
}: GridToolbarProps) {
  const { t } = useTranslation("database");
  const [nameEditing, setNameEditing] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterDraft, setFilterDraft] = useState<DatabaseFilterPayload | null>(filter ?? null);
  const [formulaOpen, setFormulaOpen] = useState(false);

  // --- The display name: the bridge's table name (the name is the
  //     table's attribute — every block over the tableId stands it live;
  //     the block's legacy `name` attr is ignored over the display).
  const displayName = data.table?.name ?? tableId;
  const resolvedRowCount = totalRows ?? data.rows.length;
  const hasActiveFilter = filter !== undefined && filter.conditions.length > 0;
  // The standalone's stand (the block's id's absence — the consumer's own
  // page's table): the table's name stands off — the standalone's grid is
  // the consumer's own visual element (the consumer's heading stands the
  // name), so the toolbar keeps no name display or rename over it.

  // The formula editor's stands (the field's candidates + the formula
  // columns' text's seeds — the replace's mode's initial stand).
  const formulaFields: FormulaParserField[] = table.columns
    .filter(
      (column) =>
        column.formula === undefined &&
        column.system === undefined &&
        column.refKind === undefined &&
        FORMULA_FIELD_TYPES.has(column.type)
    )
    .map((column) => ({ name: column.name, columnId: column.id }));
  const formulaFieldNames = new Map(formulaFields.map((field) => [field.columnId, field.name]));
  const formulaColumnTexts = table.columns
    .filter((column) => column.computed !== undefined && column.formula !== undefined)
    .map((column) => ({
      columnId: column.id,
      name: column.name,
      text: exprToText(column.formula!.expr, formulaFieldNames),
    }));

  const commitName = (draft: string) => {
    setNameEditing(false);
    const trimmed = draft.trim();
    if (trimmed === "" || trimmed === data.table?.name) return;
    // The mutation hook reports failures through the grid's error note.
    void data.renameTable(trimmed).catch(() => undefined);
  };
  // History actions report bridge failures without rejecting.
  const undoStep = () => void data.undo();
  const redoStep = () => void data.redo();
  const applyFilter = () => {
    onViewChange({ filter: filterDraft });
    setFilterOpen(false);
  };
  const onFilterOpenChange = (open: boolean) => {
    setFilterOpen(open);
    if (open) setFilterDraft(filter ?? null);
  };
  const resetFilterDraft = () => setFilterDraft(emptyFilter());
  // The mutation hook reports insert failures through the grid's error note.
  const insertEmptyRow = () => void data.insertRow({}).catch(() => undefined);

  return (
    <div data-slot="docblocks/database-toolbar" className="flex flex-wrap items-center gap-2">
      {showName &&
        (nameEditing ? (
          <InlineEditInput
            size="sm"
            initial={displayName}
            selectOnMount
            ariaLabel={t("renameTable.aria", { name: displayName })}
            slot="docblocks/database-name-input"
            className={cn(
              GRID_CHROME_FRAME,
              `h-auto min-w-32 px-1 py-0.5 text-(length:--docblocks-font-size) font-(--docblocks-heading-font-weight)`
            )}
            onCommit={commitName}
            onCancel={() => setNameEditing(false)}
          />
        ) : readOnly ? (
          // The read-only stand (view / published): the name's display is
          // plain (the rename's entry is off).
          <span data-slot="docblocks/database-name" className="font-(--docblocks-heading-font-weight)">
            {displayName}
          </span>
        ) : (
          <Button
            data-slot="docblocks/database-name"
            variant="ghost"
            size="sm"
            title={t("common:rename")}
            className={
              // The frame-less stand (the look's own: no border) — the
              // primitive's chrome frame stands off.
              " h-auto cursor-text border-0 bg-transparent px-1 text-(length:--docblocks-font-size) " +
              "font-(--docblocks-heading-font-weight) hover:bg-transparent hover:opacity-70 " +
              "hover:text-inherit dark:bg-transparent dark:hover:bg-transparent"
            }
            onClick={() => setNameEditing(true)}
          >
            {displayName}
          </Button>
        ))}
      <GridRowCount total={resolvedRowCount} visible={data.rows.length} filtered={hasActiveFilter} />
      {!readOnly && (
        <Button
          data-slot="docblocks/database-add-row"
          variant="outline"
          size="sm"
          className="bg-accent text-accent-foreground select-none"
          onClick={insertEmptyRow}
        >
          {t("rows.add")}
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">
        {readOnly ? null : (
          <GridHistoryButtons canUndo={data.canUndo} canRedo={data.canRedo} onUndo={undoStep} onRedo={redoStep} />
        )}
        {readOnly ? null : (
          <ColumnManager
            columns={table.columns}
            columnOrder={columnOrder}
            hiddenColumns={hiddenColumns}
            columnWidths={columnWidths}
            frozenColumns={frozenColumns}
            onViewChange={onViewChange}
          />
        )}
        {readOnly ? null : (
          <GridSortMenu columns={table.columns} sort={sort} onViewChange={onViewChange} disabled={!sortSupported} />
        )}
        {readOnly ? null : <GridRowHeightMenu rowHeight={rowHeight} onViewChange={onViewChange} />}
        {readOnly || data.formulas === null || formulaFields.length === 0 ? null : (
          <Popover open={formulaOpen} onOpenChange={setFormulaOpen}>
            <PopoverTrigger asChild>
              <Button data-slot="docblocks/database-formula" variant="outline" size="sm">
                {t("toolbar.formula")}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96">
              <FormulaEditor
                tableId={tableId}
                formulas={data.formulas}
                fields={formulaFields}
                formulaColumns={formulaColumnTexts}
                schemaRevision={data.schemaRevision}
                onClose={() => setFormulaOpen(false)}
              />
            </PopoverContent>
          </Popover>
        )}
        {readOnly ? null : (
          <Popover open={filterOpen} onOpenChange={onFilterOpenChange}>
            <PopoverTrigger asChild>
              <Button
                data-slot="docblocks/database-filter"
                variant="outline"
                size="sm"
                data-active={hasActiveFilter ? "true" : undefined}
                data-disabled={resolvedRowCount === 0 ? true : undefined}
                disabled={resolvedRowCount === 0}
              >
                {t("toolbar.filter")}
                {hasActiveFilter ? " •" : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-fit max-w-xl min-w-110">
              <div className="flex flex-col gap-2.5">
                <FilterBuilder
                  value={filterDraft}
                  columns={table.columns}
                  onChange={setFilterDraft}
                  refTableData={refTableData}
                />
                {/* The footer's stand: the apply/clear over the separator's line (not stuck to the add rows — the popover's own 10px rhythm over both sides of the line). */}
                <div
                  data-slot="docblocks/filter-footer"
                  className="flex items-center gap-2 border-t border-border pt-2.5"
                >
                  <Button data-slot="docblocks/filter-clear" variant="outline" size="sm" onClick={resetFilterDraft}>
                    {t("common:clear")}
                  </Button>
                  <Button
                    data-slot="docblocks/filter-apply"
                    variant="outline"
                    size="sm"
                    disabled={!filterIsComplete(filterDraft, table.columns)}
                    className="bg-accent text-accent-foreground"
                    onClick={applyFilter}
                  >
                    {t("toolbar.apply")}
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  );
}

export { GridToolbar };
export type { GridToolbarProps };
