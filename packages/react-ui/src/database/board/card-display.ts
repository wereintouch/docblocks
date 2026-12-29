import type { TFunction } from "i18next";

import type { MentionProvider } from "../../editor-provider";
import type { BridgeColumn } from "../bridge";
import { columnAnnotation } from "../bridge";
import { dateCellLabel, dateTimeCellLabel, parseCellDateTime } from "../grid/cell-datetime";
import { cellTextOf } from "../grid/cell-text";
import { ratingConfig, ratingValue } from "../grid/cells/rating-value";
import { numberCellDisplay } from "../grid/number-display";
import { systemCellText } from "../grid/system-columns";
import { refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import type { DetailRow as CardRow } from "../use-database-table/models";

function cardValue(
  row: CardRow,
  column: BridgeColumn,
  refs: RefTableDataMap,
  locale: string,
  t: TFunction<"databaseBoard">,
  mentionProvider?: MentionProvider
): string {
  const value =
    column.system === "id"
      ? row.id
      : column.system === "created"
        ? row.createdAt
        : column.system === "updated"
          ? row.updatedAt
          : row.cells[column.id];
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) return "";
  if (column.refKind !== undefined) {
    const entry = refEntryOf(column);
    const data = entry === undefined ? undefined : refs[refEntryKey(entry)];
    const display = (id: unknown) => {
      if (column.refKind === "row" && data?.denied) return String(id);
      return data?.displays[String(id)] || t("unavailable");
    };
    return Array.isArray(value) ? value.map(display).join(", ") : display(value);
  }
  if (column.system !== undefined) return systemCellText(column, value, locale);
  if (column.type === "user") {
    return typeof value === "string" ? `@${mentionProvider?.resolveLabel?.("user", value) || value}` : "";
  }
  if (column.type === "rating") {
    const { max } = ratingConfig(column.rating);
    const score = ratingValue(value, max);
    return score === null ? "" : t("database:special.ratingValue", { value: score, max });
  }
  const kind = columnAnnotation(column).valueInput;
  if (kind === "boolean" && typeof value === "boolean") return t(value ? "yes" : "no");
  if (kind === "number") return numberCellDisplay(column, String(value));
  if (kind === "date" || kind === "datetime") {
    const date = parseCellDateTime(value);
    if (date) return kind === "date" ? dateCellLabel(date, locale) : dateTimeCellLabel(date, locale);
  }
  return cellTextOf(value);
}

export { cardValue };
export type { CardRow };
