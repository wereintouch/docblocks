import { useTranslation } from "react-i18next";

import { Fragment, memo, useMemo, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";
import { GridDataRow } from "./GridDataRow";
import { cellIdsOf } from "./cell-text";
import { GRID_CHROME_FRAME } from "./constants";
import type { GridTableProps } from "./models";
import { useGridActions } from "./use-grid-actions";
import { useGridRowWindow } from "./use-grid-row-window";

interface GridRowsProps extends Pick<
  GridTableProps,
  | "rows"
  | "columns"
  | "scrollerRef"
  | "tableRef"
  | "data"
  | "selectedCells"
  | "pasteRange"
  | "editingCell"
  | "setEditingCell"
  | "onCellPointerDown"
  | "booleanPressRef"
  | "pendingRowId"
  | "refTableData"
  | "readOnly"
  | "sorted"
  | "rowHeight"
  | "frozenCount"
  | "filter"
> {
  onExpand?: (id: string) => void;
  rowTrackPx: number;
}

// Only rows intersecting the selection receive a set. Moving a single selection
// therefore invalidates its old and new rows, not the entire virtual window.
function groupCells(keys: Set<string>) {
  const groups = new Map<string, Set<string>>();
  for (const key of keys) {
    const [row, column] = cellIdsOf(key);
    let group = groups.get(row);
    if (!group) {
      group = new Set();
      groups.set(row, group);
    }
    group.add(column);
  }
  return groups;
}

function GridRows(props: GridRowsProps) {
  const {
    rows,
    columns,
    scrollerRef,
    tableRef,
    rowTrackPx,
    data,
    selectedCells,
    pasteRange,
    editingCell,
    booleanPressRef,
    pendingRowId,
    refTableData,
    filter,
    readOnly = false,
    sorted = false,
    rowHeight = "normal",
    frozenCount = 0,
  } = props;
  const { t } = useTranslation("database");
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const [start, end] = useGridRowWindow(scrollerRef, tableRef, rows.length, rowTrackPx);
  const selected = useMemo(() => groupCells(selectedCells), [selectedCells]);
  const pasted = useMemo(() => groupCells(pasteRange), [pasteRange]);
  const editing = editingCell === null ? null : cellIdsOf(editingCell);
  const actions = useGridActions(props);

  const indices = new Set<number>();
  for (let index = start; index < end; index++) indices.add(index);
  for (const id of [editing?.[0], pendingRowId]) {
    if (id == null) continue;
    const index = rows.findIndex((row) => row.rowId === id);
    if (index >= 0) indices.add(index);
  }
  let previous = -1;
  const visible = [...indices]
    .sort((a, b) => a - b)
    .map((index) => {
      const gap = index - previous - 1;
      previous = index;
      const row = rows[index]!;
      const id = row.rowId;
      const pending = id === pendingRowId;
      return (
        <Fragment key={id}>
          {gap > 0 && <div aria-hidden style={{ gridColumn: "1 / -1", gridRow: `span ${gap}` }} />}
          <GridDataRow
            row={row}
            rowIndex={index}
            columns={columns}
            refTableData={refTableData}
            actions={actions}
            selected={selected.get(id)}
            singleSelected={selectedCells.size === 1 && selected.has(id)}
            pasted={pasted.get(id)}
            editing={editing?.[0] === id ? editing[1] : undefined}
            revision={editing?.[0] === id ? data.revisionOf(id) : undefined}
            booleanPressRef={booleanPressRef}
            rowHeight={rowHeight}
            frozenCount={frozenCount}
            lastRow={index === rows.length - 1}
            filterPending={pending}
            menuOpen={rowMenu === id}
            setRowMenu={setRowMenu}
            canMoveUp={!pending && index > 0}
            canMoveDown={!pending && index < rows.length - 1 && rows[index + 1]?.rowId !== pendingRowId}
            expandable={!!props.onExpand}
            sorted={sorted}
            readOnly={readOnly}
          />
        </Fragment>
      );
    });
  const trailing = rows.length - previous - 1;
  return (
    <>
      {visible}
      {trailing > 0 && <div aria-hidden style={{ gridColumn: "1 / -1", gridRow: `span ${trailing}` }} />}
      {data.nextCursor !== null && (
        <div
          data-slot="docblocks/database-load-more-row"
          className="flex items-center justify-center"
          style={{ gridColumn: "1 / -1" }}
        >
          <Button
            data-slot="docblocks/database-load-more"
            variant="outline"
            size="sm"
            className={cn(
              GRID_CHROME_FRAME,
              `h-auto cursor-pointer px-2 py-1 text-(length:--docblocks-font-size) font-normal shadow-none select-none`,
              "text-(--docblocks-placeholder-color) hover:bg-transparent",
              "hover:text-(--docblocks-text-color) dark:hover:bg-transparent"
            )}
            onClick={() => void data.loadMore().catch(() => undefined)}
          >
            {t("rows.loadMore")}
          </Button>
        </div>
      )}

      {rows.length === 0 && (
        <div
          data-slot="docblocks/database-empty"
          className="
            px-(--docblocks-table-cell-padding) py-(--docblocks-block-spacing) text-(length:--docblocks-font-size)
            text-(--docblocks-placeholder-color) select-none
          "
        >
          {filter !== undefined ? t("rows.noneFiltered") : t("rows.none")}
        </div>
      )}
    </>
  );
}

const MemoGridRows = memo(GridRows);

export { MemoGridRows as GridRows };
export type { GridRowsProps };
