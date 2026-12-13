import type { ImportColumnType, ImportSampleValue, ImportSettings } from "docblocks-react-ui";

import { scalarConverter } from "../conversion-scalars";
import { UNCACHED } from "./constants";
import { importDate, importLocalInstant } from "./dates";
import type { SourceCell } from "./models";

const CODE_NUMBER = /^[+-]?0\d/;

type ImportCast = { value: ImportSampleValue } | { reason: string };

function castImportValue(
  raw: Exclude<SourceCell, undefined | null>,
  type: ImportColumnType,
  settings: ImportSettings,
  styledDate = false
): ImportCast {
  if (raw === UNCACHED) return { reason: "missing_formula_cache" };
  if (type === "json") return { value: raw };
  if (typeof raw === "object") return { reason: `invalid_${type}` };
  if (type === "text" || type === "enum") return { value: String(raw) };
  if (typeof raw === "string" && type === "date") {
    const value = importDate(raw, styledDate ? "YYYY-MM-DD" : settings.dateFormat);
    return value === undefined ? { reason: "invalid_date" } : { value };
  }
  if (typeof raw === "string" && type === "timestamptz") {
    const instant = scalarConverter("text", "timestamptz")(raw);
    if ("value" in instant) return { value: instant.value };
    return importLocalInstant(raw, styledDate ? "YYYY-MM-DD" : settings.dateFormat, settings.timezone);
  }
  const source = typeof raw === "boolean" ? "boolean" : typeof raw === "number" ? "numeric" : "text";
  const cast = scalarConverter(source, type)(raw);
  return "reason" in cast ? cast : { value: cast.value };
}

function inferImportType(
  values: SourceCell[],
  settings: ImportSettings,
  styledDates: boolean[] = []
): ImportColumnType {
  const present = values
    .map<{ value: SourceCell; styledDate: boolean | undefined }>((value, index) => ({
      value,
      styledDate: styledDates[index],
    }))
    .filter(({ value }) => value != null && value !== UNCACHED && value !== "");
  if (present.length === 0) return "text";
  if (present.some(({ value }) => typeof value === "object")) return "json";
  if (present.some(({ value }) => typeof value === "string" && CODE_NUMBER.test(value))) return "text";
  for (const type of ["boolean", "integer", "numeric", "date", "timestamptz"] as const) {
    if (
      present.every(
        ({ value, styledDate }) => value != null && !("reason" in castImportValue(value, type, settings, styledDate))
      )
    )
      return type;
  }
  return "text";
}

export { castImportValue, inferImportType };
