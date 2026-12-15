import { useTranslation } from "react-i18next";

import type { BoardViewPreferences, BridgeColumn, RowWire } from "../bridge";
import { RowLinkChips } from "../grid/cells/RowLinkChips";
import { columnDisplayName } from "../grid/system-columns";
import { refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardRowDialog } from "./BoardRowDialog";
import { cardValue } from "./card-display";

interface CardProps {
  row: RowWire;
  columns: BridgeColumn[];
  preferences: BoardViewPreferences;
  refs: RefTableDataMap;
}

function BoardCardFace({ row, columns, preferences, refs }: CardProps) {
  const { t, i18n } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const title = columns.find((column) => column.id === preferences.titleColumnId);
  const titleError = title !== undefined && row.cellErrors?.[title.id] !== undefined;
  const titleText = title === undefined || titleError ? "" : cardValue(row, title, refs, i18n.language, t);
  const fields = preferences.fieldIds.flatMap((id) => {
    const column = columns.find((item) => item.id === id);
    return column === undefined || column.id === title?.id ? [] : [column];
  });
  function links(column: BridgeColumn) {
    if (column.refKind !== "row" || row.cellErrors?.[column.id]) return;
    const entry = refEntryOf(column);
    const data = entry && refs[refEntryKey(entry)];
    const value = row.cells[column.id];
    if (!data?.target || !value || (Array.isArray(value) && !value.length)) return;
    return <RowLinkChips column={column} data={data} value={value} fallback={t("unavailable")} />;
  }
  const heading = title && links(title);
  return (
    <>
      <span className="block font-medium">{heading || titleText || t("untitled")}</span>
      {titleError && (
        <span role="alert" className="block text-destructive">
          {t("formulaError")}
        </span>
      )}
      {fields.map((column) => (
        <span key={column.id} className="block text-sm">
          <span className="text-muted-foreground">{columnDisplayName(column, databaseT)}: </span>
          {row.cellErrors?.[column.id] !== undefined ? (
            <span role="alert" className="text-destructive">
              {t("formulaError")}
            </span>
          ) : (
            (links(column) ?? (
              <span className="inline-block rounded-md border border-border bg-muted px-1.5 py-0.5">
                {cardValue(row, column, refs, i18n.language, t) || t("empty")}
              </span>
            ))
          )}
        </span>
      ))}
    </>
  );
}

export { BoardCardFace, BoardRowDialog };
