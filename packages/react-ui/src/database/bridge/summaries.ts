import type { DatabaseSummary } from "docblocks-core";

import { columnAnnotation } from "./annotation";
import { conditionMatches } from "./filter";
import type { BridgeColumn } from "./grid-types";
import { NUMBER_SUMMARY_OPS, summarizeNumbers } from "./summary-numbers";
import type { RowWire } from "./wire-types";

type SummaryOp = DatabaseSummary["op"];
type SummaryResult = DatabaseSummary & { value: number | string | null };
type SummaryPopulation = { filled: unknown[]; empty: number };

const BASE_SUMMARY_OPS = ["countEmpty", "countFilled", "percentEmpty", "percentFilled", "unique"] as const;
const DATE_SUMMARY_OPS = [...BASE_SUMMARY_OPS, "earliest", "latest"] as const;
const NUMERIC_SUMMARY_OPS = [...BASE_SUMMARY_OPS, ...NUMBER_SUMMARY_OPS] as const;
const PERCENT_MULTIPLIER = 100;
const SUBMILLISECOND_DIGITS = /[Tt ]\d{2}:\d{2}:\d{2}\.\d{3}(\d+)/;

function summaryOps(column: BridgeColumn): readonly SummaryOp[] {
  if (column.system === "id") return BASE_SUMMARY_OPS;
  if (column.system === "created" || column.system === "updated") return DATE_SUMMARY_OPS;
  if (column.refKind !== undefined || column.refTableId !== undefined || column.refMany) return BASE_SUMMARY_OPS;
  const { valueInput } = columnAnnotation(column);
  if (valueInput === "date" || valueInput === "datetime") return DATE_SUMMARY_OPS;
  if (valueInput === "number" || column.exactNumber !== undefined || column.type === "rating")
    return NUMERIC_SUMMARY_OPS;
  return BASE_SUMMARY_OPS;
}

function summaryCellValue(row: RowWire, column: BridgeColumn): unknown {
  switch (column.system) {
    case "id":
      return row.id;
    case "created":
      return row.createdAt;
    case "updated":
      return row.updatedAt;
    default:
      return Object.hasOwn(row.cells, column.id) ? row.cells[column.id] : undefined;
  }
}

function summaryPopulation(column: BridgeColumn, rows: readonly RowWire[]): SummaryPopulation {
  const filled: unknown[] = [];
  let empty = 0;
  for (const row of rows) {
    if (column.system === undefined && row.cellErrors && Object.hasOwn(row.cellErrors, column.id)) continue;
    const value = summaryCellValue(row, column);
    if (conditionMatches("empty", value, undefined)) empty += 1;
    else filled.push(value);
  }
  return { filled, empty };
}

function summaryPercent(count: number, total: number): number {
  return total === 0 ? 0 : (count * PERCENT_MULTIPLIER) / total;
}

/** Wire objects compare by content; ordinary arrays retain their order. */
function summaryDistinctKey(value: unknown, many: boolean): string | undefined {
  if (many && Array.isArray(value)) {
    const ids = value.filter((id): id is string => typeof id === "string");
    return JSON.stringify([...new Set(ids)].sort());
  }
  return JSON.stringify(value, (_key: string, entry: unknown) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : Number(a > b))));
  });
}

function dateExtreme(filled: readonly unknown[], op: "earliest" | "latest"): string | null {
  let best: { value: string; milliseconds: number; fraction: string } | undefined;
  for (const value of filled) {
    if (typeof value !== "string") continue;
    const milliseconds = Date.parse(value);
    if (!Number.isFinite(milliseconds)) continue;
    // Date.parse truncates to milliseconds; compare the remaining digits when instants tie.
    const fraction = SUBMILLISECOND_DIGITS.exec(value)?.[1]?.replace(/0+$/, "") ?? "";
    const order = best === undefined ? 0 : milliseconds - best.milliseconds;
    if (
      best === undefined ||
      (op === "earliest"
        ? order < 0 || (order === 0 && fraction < best.fraction)
        : order > 0 || (order === 0 && fraction > best.fraction))
    ) {
      best = { value, milliseconds, fraction };
    }
  }
  return best?.value ?? null;
}

function summaryValue(
  column: BridgeColumn,
  { filled, empty }: SummaryPopulation,
  op: SummaryOp
): SummaryResult["value"] {
  switch (op) {
    case "countEmpty":
      return empty;
    case "countFilled":
      return filled.length;
    case "percentEmpty":
      return summaryPercent(empty, empty + filled.length);
    case "percentFilled":
      return summaryPercent(filled.length, empty + filled.length);
    case "unique":
      return new Set(filled.map((value) => summaryDistinctKey(value, column.refMany === true))).size;
    case "earliest":
    case "latest":
      return dateExtreme(filled, op);
    case "max":
    case "min":
    case "average":
    case "sum":
    case "median":
      return summarizeNumbers(filled, op, column.exactNumber);
  }
}

function summarizeRows(
  columns: readonly BridgeColumn[],
  rows: readonly RowWire[],
  requests: readonly DatabaseSummary[]
): SummaryResult[] {
  const columnsById = new Map(columns.map((column) => [column.id, column]));
  const populations = new Map<string, SummaryPopulation>();
  const results: SummaryResult[] = [];
  for (const { columnId, op } of requests) {
    const column = columnsById.get(columnId);
    if (column === undefined || !summaryOps(column).includes(op)) continue;
    let population = populations.get(columnId);
    if (population === undefined) {
      population = summaryPopulation(column, rows);
      populations.set(columnId, population);
    }
    results.push({ columnId, op, value: summaryValue(column, population, op) });
  }
  return results;
}

export { summarizeRows, summaryOps };
