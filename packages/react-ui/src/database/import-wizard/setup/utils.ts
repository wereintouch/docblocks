import type { ImportGridRange, ImportSettings } from "../../bridge";

function checkGridRange({ header, firstColumn, lastColumn, lastDataRow }: ImportGridRange) {
  const bounds = [firstColumn, lastColumn, lastDataRow];
  if (header.kind === "header") bounds.push(header.firstRow, header.lastRow);
  if (header.kind === "noHeader") bounds.push(header.firstDataRow);
  if (!bounds.every((bound) => bound === undefined || (Number.isSafeInteger(bound) && bound >= 1))) return false;
  if (lastColumn !== undefined && lastColumn < (firstColumn ?? 1)) return false;
  if (header.kind === "auto") return true;
  if (header.kind === "header") {
    return header.firstRow <= header.lastRow && (lastDataRow === undefined || lastDataRow > header.lastRow);
  }
  return lastDataRow === undefined || lastDataRow >= header.firstDataRow;
}

function checkImportSettings(settings: ImportSettings) {
  if (settings.format !== "json" && !checkGridRange(settings.range)) return "invalidRange";
  if (settings.format === "csv" && settings.delimiter !== undefined && [...settings.delimiter].length !== 1) {
    return "invalidDelimiter";
  }
  return null;
}

export { checkImportSettings };
