import { BridgeError } from "docblocks-react-ui";
import type { ImportSettings } from "docblocks-react-ui";

import { LIMITS } from "./constants";
import type { GridRecord } from "./models";
import { checkLimits, fail, isHeaderText } from "./selection-helpers";

function readCsv(bytes: Uint8Array, settings: Extract<ImportSettings, { format: "csv" }>): GridRecord[] {
  if (bytes.length > LIMITS.maxFileBytes)
    throw new BridgeError("payload_too_large", "File is too large.", { details: { reason: "max_file_bytes" } });
  if (settings.encoding !== "utf-8" && settings.encoding !== "windows-1251") fail("invalid_settings");
  if (
    settings.delimiter !== undefined &&
    (typeof settings.delimiter !== "string" || settings.delimiter.length !== 1 || /[\r\n"]/.test(settings.delimiter))
  )
    fail("invalid_settings");
  const range = settings.range;
  if (!range || !range.header) fail("invalid_settings");
  const positive = (n: unknown) => n === undefined || (typeof n === "number" && Number.isSafeInteger(n) && n > 0);
  const header = range.header;
  if (
    !positive(range.firstColumn) ||
    !positive(range.lastColumn) ||
    !positive(range.lastDataRow) ||
    (range.firstColumn !== undefined && range.lastColumn !== undefined && range.lastColumn < range.firstColumn) ||
    (header.kind === "header" &&
      (!positive(header.firstRow) ||
        !positive(header.lastRow) ||
        header.firstRow === undefined ||
        header.lastRow === undefined ||
        header.lastRow < header.firstRow)) ||
    (header.kind === "noHeader" && (!positive(header.firstDataRow) || header.firstDataRow === undefined)) ||
    !["auto", "header", "noHeader"].includes(header.kind)
  )
    fail("invalid_settings");
  const firstData =
    header.kind === "header" ? header.lastRow + 1 : header.kind === "noHeader" ? header.firstDataRow : 1;
  if (range.lastDataRow !== undefined && range.lastDataRow < firstData) fail("invalid_settings");
  if (range.lastColumn !== undefined) checkLimits(0, range.lastColumn - (range.firstColumn ?? 1) + 1);
  let text: string;
  try {
    text = new TextDecoder(settings.encoding, { fatal: true }).decode(bytes);
  } catch {
    return fail("invalid_file");
  }
  const detect = (candidate: string): number => {
    let quoted = false;
    let count = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '"') {
        if (quoted && text[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && (text[i] === "\n" || text[i] === "\r")) break;
      else if (!quoted && text[i] === candidate) count++;
    }
    return count;
  };
  const delimiter =
    settings.delimiter ??
    [",", ";", "\t", "|"].reduce((best, candidate) => (detect(candidate) > detect(best) ? candidate : best), ",");
  const records: GridRecord[] = [];
  let cells: string[] = [];
  let segment = 0;
  let quotedEnd: number | undefined;
  let autoHeader = false;
  let line = 1;
  let start = 1;
  let column = 1;
  let quoted = false;
  let closed = false;
  let dataRows = 0;
  let maxColumns = 0;
  const includeRow = () =>
    (header.kind === "auto" && records.length === 0) ||
    (header.kind === "header" && start >= header.firstRow && start <= header.lastRow) ||
    (start >= firstData && (range.lastDataRow === undefined || start <= range.lastDataRow));
  const includeCell = () =>
    includeRow() &&
    column >= (range.firstColumn ?? 1) &&
    (range.lastColumn === undefined || column <= range.lastColumn);
  const endCell = (end: number) => {
    if (includeCell()) {
      const value = text.slice(segment, quotedEnd ?? end);
      cells[column - 1] = quotedEnd === undefined ? value : value.replace(/""/g, '"');
      const count = column - (range.firstColumn ?? 1) + 1;
      if (count > LIMITS.maxColumns) fail("max_columns", true);
      maxColumns = Math.max(maxColumns, count);
    }
    quotedEnd = undefined;
    column++;
    closed = false;
  };
  const endRow = () => {
    if (includeRow()) {
      if (header.kind === "auto" && records.length === 0) {
        autoHeader = cells.some(isHeaderText);
      }
      if (
        !(header.kind === "auto" && records.length === 0 && autoHeader) &&
        start >= firstData &&
        (range.lastDataRow === undefined || start <= range.lastDataRow)
      ) {
        dataRows++;
        checkLimits(
          dataRows,
          range.lastColumn === undefined ? maxColumns : range.lastColumn - (range.firstColumn ?? 1) + 1
        );
      }
      records.push({ row: start, cells });
      if (records.length > LIMITS.maxRows + 1) fail("max_rows", true);
    }
    cells = [];
    column = 1;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i++;
        } else {
          quotedEnd = i;
          quoted = false;
          closed = true;
        }
      } else if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
    } else if (ch === delimiter) {
      endCell(i);
      segment = i + 1;
    } else if (ch === "\r" || ch === "\n") {
      endCell(i);
      endRow();
      if (ch === "\r" && text[i + 1] === "\n") i++;
      line++;
      start = line;
      segment = i + 1;
    } else if (ch === '"' && i === segment && !closed) {
      quoted = true;
      segment = i + 1;
    } else if (ch === '"' || closed) fail("invalid_file");
  }
  if (quoted) fail("invalid_file");
  if (segment < text.length || column > 1 || closed) {
    endCell(text.length);
    endRow();
  }
  return records;
}

export { readCsv };
