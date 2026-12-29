import { columnAnnotation, parseCellValue } from "../bridge";
import type { BridgeColumn, CellValueParse } from "../bridge";
import { parseCellDateTime } from "../grid/cell-datetime";
import { ratingConfig, ratingValue } from "../grid/cells/rating-value";
import { parseExactNumberValue } from "../number-format";

function fieldDraft(column: BridgeColumn, value: unknown): string {
  if (value == null) return "";
  if (column.type === "user") return typeof value === "string" ? value : "";
  if (column.type === "rating") {
    const score = ratingValue(value, ratingConfig(column.rating).max);
    return score === null ? "" : String(score);
  }
  if (columnAnnotation(column).valueInput === "datetime") {
    const date = parseCellDateTime(value);
    if (date) {
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      return local
        .toISOString()
        .slice(0, -1)
        .replace(/\.000$/, "");
    }
  }
  return String(value);
}

function parseFieldValue(column: BridgeColumn, raw: string): CellValueParse {
  if (column.type === "user") return { ok: true, value: raw || null };
  if (column.type === "rating") {
    if (raw === "") return { ok: true, value: null };
    const score = ratingValue(Number(raw), ratingConfig(column.rating).max);
    return score === null ? { ok: false, error: "Invalid rating" } : { ok: true, value: score };
  }
  if (column.exactNumber !== undefined)
    return parseExactNumberValue(raw || null, column.exactNumber, column.allowNegative);
  const kind = columnAnnotation(column).valueInput;
  const result = parseCellValue(kind, raw);
  if (result.ok && kind === "datetime" && raw.includes(".")) return { ok: true, value: new Date(raw).toISOString() };
  if (
    result.ok &&
    kind === "number" &&
    column.allowNegative === false &&
    typeof result.value === "number" &&
    result.value < 0
  )
    return { ok: false, error: "Invalid value" };
  return result;
}

export { fieldDraft, parseFieldValue };
