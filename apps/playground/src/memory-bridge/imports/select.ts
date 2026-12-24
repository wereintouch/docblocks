import type { ImportSettings } from "docblocks-react-ui";

import type { GridRecord, ImportSelection } from "./models";
import { checkLimits, fail, isHeaderText, uniqueLabels } from "./selection-helpers";

function columnName(index: number): string {
  let value = index + 1;
  let result = "";
  while (value > 0) {
    value--;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function selectGrid(
  records: GridRecord[],
  settings: Extract<ImportSettings, { format: "csv" | "xlsx" }>
): ImportSelection {
  const range = settings.range;
  if (!range || !range.header || (settings.format === "xlsx" && !settings.sheet)) fail("invalid_settings");
  const positive = (value: number | undefined) => value === undefined || (Number.isSafeInteger(value) && value > 0);
  const first = records[0];
  const looksLikeHeader = first?.cells.some((cell, index) => !first.dateColumns?.has(index) && isHeaderText(cell));
  const header =
    range.header.kind === "auto"
      ? looksLikeHeader
        ? { kind: "header" as const, firstRow: first?.row ?? 1, lastRow: first?.row ?? 1 }
        : { kind: "noHeader" as const, firstDataRow: first?.row ?? 1 }
      : range.header;
  if (
    (header.kind !== "header" && header.kind !== "noHeader") ||
    (header.kind === "header" &&
      (header.firstRow === undefined ||
        header.lastRow === undefined ||
        !positive(header.firstRow) ||
        !positive(header.lastRow) ||
        header.lastRow < header.firstRow)) ||
    (header.kind === "noHeader" && (header.firstDataRow === undefined || !positive(header.firstDataRow))) ||
    !positive(range.firstColumn) ||
    !positive(range.lastColumn) ||
    !positive(range.lastDataRow)
  )
    fail("invalid_settings");
  const firstColumn = range.firstColumn ?? 1;
  const available = records.reduce((max, record) => Math.max(max, record.cells.length), 0);
  const lastColumn = range.lastColumn ?? Math.max(firstColumn, available);
  if (lastColumn < firstColumn) fail("invalid_settings");
  const firstDataRow = header.kind === "header" ? header.lastRow + 1 : header.firstDataRow;
  if (range.lastDataRow !== undefined && range.lastDataRow < firstDataRow) fail("invalid_settings");
  const count = lastColumn - firstColumn + 1;
  let rowCount = 0;
  for (const record of records) {
    if (record.row >= firstDataRow && (range.lastDataRow === undefined || record.row <= range.lastDataRow)) rowCount++;
  }
  checkLimits(rowCount, count);
  const selected = records.filter(
    (record) => record.row >= firstDataRow && (range.lastDataRow === undefined || record.row <= range.lastDataRow)
  );
  const headerRows =
    header.kind === "header"
      ? records.filter((record) => record.row >= header.firstRow && record.row <= header.lastRow)
      : [];
  const names = Array.from({ length: count }, (_, index) =>
    headerRows
      .map((record) => record.cells[firstColumn - 1 + index])
      .filter((value) => value !== undefined && value !== null && value !== "")
      .map(String)
      .join(" ")
  );
  const labels = uniqueLabels(names);
  const keys =
    settings.format === "xlsx" ? labels.map((_, index) => columnName(firstColumn - 1 + index)) : uniqueLabels(names);
  const sheet = settings.format === "xlsx" ? { id: settings.sheet, name: settings.sheet } : null;
  return {
    sheet,
    range: { kind: "grid", header, firstColumn, lastColumn, lastDataRow: selected.at(-1)?.row ?? null },
    fields: labels.map((label, index) => ({ key: keys[index]!, label })),
    records: selected.map((record) => ({
      location: { kind: "grid", sheet: sheet?.id ?? null, row: record.row },
      cells: Array.from({ length: count }, (_, index) => record.cells[firstColumn - 1 + index]),
      dateColumns:
        record.dateColumns &&
        new Set(
          [...record.dateColumns]
            .filter((column) => column >= firstColumn - 1 && column < lastColumn)
            .map((column) => column - firstColumn + 1)
        ),
    })),
  };
}

export { checkLimits, fail, selectGrid, uniqueLabels };
export { readCsv } from "./csv";
export { selectJson } from "./json";
