import { type PointerEvent, useCallback } from "react";

import { BoardRowDialog } from "../board/BoardRowDialog";
import { useRowDetails } from "../board/use-row-details";
import type { GridTableProps } from "./models";

// A virtual grid row has no wrapper. Mark only its trailing cell without rerendering the window on hover.
function hoverRow(event: PointerEvent<HTMLDivElement>) {
  const table = event.currentTarget;
  const previous = table.querySelector("[data-row-hover]");
  let cell = event.type === "pointerleave" ? null : (event.target as Element).closest("[data-row-id]");
  if (cell?.parentElement !== table) cell = null;
  while (cell && cell.getAttribute("data-slot") !== "docblocks/database-row-menu") cell = cell.nextElementSibling;
  if (previous !== cell) {
    previous?.removeAttribute("data-row-hover");
    cell?.setAttribute("data-row-hover", "");
  }
}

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

export { hoverRow, useGridRowDetails };
