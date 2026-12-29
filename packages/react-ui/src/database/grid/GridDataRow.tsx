import { memo } from "react";
import type { RefObject } from "react";

import { deepEqual } from "../../state";
import type { BridgeColumn } from "../bridge";
import type { DatabaseTableRow } from "../use-database-table/models";
import type { GridRowsProps } from "./GridRows";
import { cellKeyOf } from "./cell-text";
import { DatabaseCell, RowMenuCell } from "./cells";
import { cellValueOf, isComputedColumn, isSystemColumn } from "./system-columns";
import { type RefTableData, refEntryKey, refEntryOf } from "./use-ref-tables";

interface SharedProps extends Pick<GridRowsProps, "rowHeight"> {
  actions: RefObject<GridRowsProps | null>;
  rowIndex: number;
  lastRow: boolean;
  filterPending: boolean;
  singleSelected: boolean;
  revision: string | undefined;
}

interface RowProps extends SharedProps, Pick<GridRowsProps, "columns" | "refTableData" | "readOnly" | "sorted"> {
  row: DatabaseTableRow;
  selected?: Set<string>;
  pasted?: Set<string>;
  editing?: string;
  frozenCount: number;
  menuOpen: boolean;
  setRowMenu: (value: string | null) => void;
  expandable: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

interface CellProps extends SharedProps {
  rowId: string;
  colIndex: number;
  column: BridgeColumn;
  value: unknown;
  errorCode?: string;
  refTableData?: RefTableData;
  selected: boolean;
  pasteHighlighted: boolean;
  editing: boolean;
  frozen: boolean;
}

// Snapshots replace wire objects, even for an unchanged row or multi-value cell.
// Compare only the plain display payload structurally, never callbacks or catalogs.
function sameDisplay<T extends object>(before: T, after: T, payload: keyof T) {
  return (Object.keys(after) as (keyof T)[]).every(
    (key) => Object.is(before[key], after[key]) || (key === payload && deepEqual(before[key], after[key]))
  );
}

const GridCell = memo(
  function GridCell({ actions, errorCode, ...props }: CellProps) {
    const { rowId, column, rowIndex, colIndex } = props;
    const acceptCellClick: GridRowsProps["acceptCellClick"] = (key, event) =>
      actions.current?.acceptCellClick(key, event) ?? false;
    const editable = !isSystemColumn(column) && !isComputedColumn(column);
    function endEdit() {
      const current = actions.current;
      if (current?.editingCell === cellKeyOf(rowId, column.id)) current.setEditingCell(null);
    }
    return (
      <DatabaseCell
        {...props}
        readRevision={() => actions.current?.data.revisionOf(rowId)}
        cellError={errorCode === undefined ? undefined : { code: errorCode }}
        first={colIndex === 0}
        dragDx={0}
        dragShifted={false}
        gridPreview
        acceptCellClick={acceptCellClick}
        onPointerDown={(event) => actions.current?.onCellPointerDown(rowId, column.id, rowIndex, colIndex)(event)}
        onEditStart={() => {
          const current = actions.current;
          if (current && !current.readOnly && editable) current.setEditingCell(cellKeyOf(rowId, column.id));
        }}
        onEditEnd={endEdit}
        onChange={(value, revision) => {
          const current = actions.current;
          if (!current || current.readOnly || !editable) return;
          void current.data.updateRow(rowId, { [column.id]: value }, revision).catch(() => undefined);
        }}
      />
    );
  },
  (prev, next) => sameDisplay(prev, next, "value")
);

type MenuProps = Pick<
  RowProps,
  | "actions"
  | "readOnly"
  | "sorted"
  | "menuOpen"
  | "expandable"
  | "setRowMenu"
  | "canMoveUp"
  | "canMoveDown"
  | "lastRow"
  | "filterPending"
> & { rowId: string };

const GridRowMenu = memo(function GridRowMenu({ rowId, actions, menuOpen, expandable, ...props }: MenuProps) {
  function move(direction: -1 | 1) {
    const current = actions.current;
    if (!current || current.readOnly || current.sorted) return;
    const index = current.rows.findIndex((item) => item.rowId === rowId);
    if (index < 0 || !current.rows[index + direction]) return;
    const before = current.rows[index + (direction === -1 ? -1 : 2)]?.rowId ?? null;
    void current.data.moveRow(rowId, before).catch(() => undefined);
  }
  return (
    <RowMenuCell
      {...props}
      rowId={rowId}
      rowMenu={menuOpen ? rowId : null}
      onExpand={expandable ? (id) => actions.current?.onExpand?.(id) : undefined}
      onMoveUp={() => move(-1)}
      onMoveDown={() => move(1)}
      onRemove={() => {
        const current = actions.current;
        if (current && !current.readOnly) void current.data.removeRow(rowId).catch(() => undefined);
      }}
    />
  );
});

const GridDataRow = memo(
  function GridDataRow(props: RowProps) {
    const { row, rowIndex, actions, columns, selected, pasted, editing, refTableData } = props;
    return (
      <>
        {columns.map((column, index) => {
          const entry = refEntryOf(column);
          return (
            <GridCell
              key={column.id}
              column={column}
              value={cellValueOf(row, column)}
              errorCode={row.cellErrors?.[column.id]?.code}
              rowId={row.rowId}
              rowIndex={rowIndex}
              colIndex={index}
              revision={editing === column.id ? props.revision : undefined}
              selected={selected?.has(column.id) ?? false}
              singleSelected={props.singleSelected && !!selected?.has(column.id)}
              pasteHighlighted={pasted?.has(column.id) ?? false}
              editing={editing === column.id}
              lastRow={props.lastRow}
              filterPending={props.filterPending}
              actions={actions}
              refTableData={entry && refTableData[refEntryKey(entry)]}
              rowHeight={props.rowHeight}
              frozen={index < props.frozenCount}
            />
          );
        })}
        <GridRowMenu
          rowId={row.rowId}
          actions={actions}
          readOnly={props.readOnly}
          expandable={props.expandable}
          menuOpen={props.menuOpen}
          setRowMenu={props.setRowMenu}
          sorted={props.sorted}
          canMoveUp={props.canMoveUp}
          canMoveDown={props.canMoveDown}
          lastRow={props.lastRow}
          filterPending={props.filterPending}
        />
      </>
    );
  },
  (prev, next) => sameDisplay(prev, next, "row")
);

export { GridDataRow };
