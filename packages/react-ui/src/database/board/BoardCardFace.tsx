import { useTranslation } from "react-i18next";

import type { BoardViewPreferences, BridgeColumn, RowWire } from "../bridge";
import { columnDisplayName } from "../grid/system-columns";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardRowDialog } from "./BoardRowDialog";
import { CardValue } from "./CardValue";

interface CardProps {
  row: RowWire;
  columns: BridgeColumn[];
  preferences: BoardViewPreferences;
  refs: RefTableDataMap;
}

function BoardCardFace({ row, columns, preferences, refs }: CardProps) {
  const { t } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const title = columns.find((column) => column.id === preferences.titleColumnId);
  const titleError = title !== undefined && row.cellErrors?.[title.id] !== undefined;
  const fields = preferences.fieldIds.flatMap((id) => {
    const column = columns.find((item) => item.id === id);
    return column === undefined || column.id === title?.id ? [] : [column];
  });
  function field(column: BridgeColumn) {
    return (
      <span key={column.id} className="flex items-start gap-1 py-0.5 text-sm font-normal">
        <span className="max-w-1/2 shrink-0 text-muted-foreground">{columnDisplayName(column, databaseT)}: </span>
        <span className="min-w-0 flex-1">
          <CardValue row={row} column={column} refs={refs} />
        </span>
      </span>
    );
  }
  return (
    <>
      <span className="block font-medium">
        {(!title || titleError) && t("untitled")}
        {title && <CardValue row={row} column={title} refs={refs} title />}
      </span>
      {fields.map(field)}
    </>
  );
}

export { BoardCardFace, BoardRowDialog };
