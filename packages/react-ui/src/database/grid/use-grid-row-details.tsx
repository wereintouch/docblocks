import { useCallback } from "react";

import { BoardRowDialog } from "../board/BoardRowDialog";
import { useRowDetails } from "../board/use-row-details";
import type { GridTableProps } from "./models";

function useGridRowDetails({
  cards,
  rows,
  columns,
  allColumns,
  refTableData,
  data,
  readOnly,
}: Pick<GridTableProps, "cards" | "rows" | "columns" | "allColumns" | "refTableData" | "data" | "readOnly">) {
  const lookup = useCallback(
    (id: string) => {
      const row = rows.find((item) => item.rowId === id);
      const revision = data.revisionOf(id);
      return row && revision !== undefined ? { ...row, id, revision } : undefined;
    },
    [rows, data]
  );
  const { details, open: show, save, close } = useRowDetails(cards, !!readOnly, lookup);
  const open = useCallback(
    (id: string) => {
      const row = lookup(id);
      if (row) show(row);
    },
    [lookup, show]
  );
  const dialog = details && (
    <BoardRowDialog
      key={details.row.id}
      row={details.row}
      columns={allColumns}
      refs={refTableData}
      preferences={{ titleColumnId: null, fieldIds: columns.map((column) => column.id) }}
      onClose={close}
      onSave={save}
    />
  );
  return { open, dialog };
}

export { useGridRowDetails };
