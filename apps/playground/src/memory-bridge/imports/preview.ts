import { BridgeError } from "docblocks-react-ui";
import type { ImportColumn, ImportIssue, ImportLocation, ImportSampleRow, ImportSettings } from "docblocks-react-ui";

import { timezoneFormatter } from "../conversion-timezone";
import { DATE_FORMATS } from "./dates";
import type { ImportPlan, ImportSelection } from "./models";
import { castImportValue, inferImportType } from "./values";

const ISSUE_LIMIT = 100;

function invalidSettings(reason: string): never {
  throw new BridgeError("validation", "Invalid import settings.", { details: { reason } });
}

function issueLocation(location: ImportLocation, key: string): ImportLocation {
  return location.kind === "grid" ? { ...location, field: key } : { ...location, key };
}

function columnsFor(selection: ImportSelection, settings: ImportSettings): ImportColumn[] {
  const fields = new Set(selection.fields.map(({ key }) => key));
  const overrides = new Map<string, NonNullable<ImportSettings["overrides"]>[number]>();
  if (settings.overrides !== undefined && !Array.isArray(settings.overrides)) invalidSettings("invalid_override");
  for (const override of settings.overrides ?? []) {
    if (override === null || typeof override !== "object") invalidSettings("invalid_override");
    if (!fields.has(override.sourceKey) || overrides.has(override.sourceKey)) invalidSettings("invalid_override");
    if (
      override.type !== undefined &&
      !["text", "integer", "numeric", "boolean", "date", "timestamptz", "json", "enum"].includes(override.type)
    )
      invalidSettings("invalid_override");
    if (override.skip !== undefined && typeof override.skip !== "boolean") invalidSettings("invalid_override");
    if (override.name !== undefined && (typeof override.name !== "string" || override.name.trim() === ""))
      invalidSettings("invalid_column_name");
    overrides.set(override.sourceKey, override);
  }
  const names = new Set<string>();
  return selection.fields.map((field, index) => {
    const override = overrides.get(field.key);
    const base = (override?.name ?? field.label).trim() || `Column ${index + 1}`;
    let name = base;
    let suffix = 2;
    while (names.has(name)) name = `${base} ${suffix++}`;
    names.add(name);
    const type =
      override?.type ??
      inferImportType(
        selection.records.map(({ cells }) => cells[index]),
        settings,
        selection.records.map(({ dateColumns }) => dateColumns?.has(index) ?? false)
      );
    const column: ImportColumn = {
      sourceKey: field.key,
      name,
      type,
      nullable: type !== "boolean",
      skip: override?.skip ?? false,
    };
    if (type === "enum") {
      const labels = new Set<string>();
      for (const { cells } of selection.records) {
        const raw = cells[index];
        if (raw === undefined || raw === null) continue;
        const cast = castImportValue(raw, type, settings);
        if ("value" in cast && typeof cast.value === "string") labels.add(cast.value);
      }
      column.enumOptions = [...labels].map((label) => ({ name: label }));
    }
    return column;
  });
}

function buildImportPlan(
  selection: ImportSelection,
  settings: ImportSettings,
  previewId: string,
  sampleLimit: number
): ImportPlan {
  if (settings.dateFormat !== undefined && !DATE_FORMATS.some((format) => format === settings.dateFormat))
    invalidSettings("invalid_date_format");
  if (settings.timezone !== undefined) timezoneFormatter(settings.timezone);
  const columns = columnsFor(selection, settings);
  const rows: ImportSampleRow[] = [];
  const positions: number[] = [];
  const issues: ImportIssue[] = [];
  let skippedRows = 0;
  let skippedCells = 0;
  for (const record of selection.records) {
    const cells: ImportSampleRow["cells"] = Object.create(null);
    const rowIssues: ImportIssue[] = [];
    columns.forEach((column, index) => {
      if (column.skip) return;
      const native = column.type === "json" ? record.nativeNumbers?.get(column.sourceKey) : undefined;
      if (native !== undefined && !Number.isFinite(native)) invalidSettings("invalid_json");
      const raw = native ?? record.cells[index];
      if (raw === undefined || raw === null) {
        if (!column.nullable)
          rowIssues.push({
            location: issueLocation(record.location, column.sourceKey),
            reason: "invalid_boolean",
            disposition: "skipRow",
          });
        else if (raw === null) cells[column.sourceKey] = null;
        return;
      }
      if (raw === "" && column.nullable && column.type !== "text" && column.type !== "json") {
        cells[column.sourceKey] = null;
        return;
      }
      const result = castImportValue(raw, column.type, settings, record.dateColumns?.has(index));
      if ("value" in result) cells[column.sourceKey] = result.value;
      else {
        rowIssues.push({
          location: issueLocation(record.location, column.sourceKey),
          reason: result.reason,
          disposition: column.nullable ? "skipCell" : "skipRow",
        });
        if (column.nullable) cells[column.sourceKey] = null;
      }
    });
    const rejected = rowIssues.some(({ disposition }) => disposition === "skipRow");
    if (rejected) {
      skippedRows++;
      issues.push(...rowIssues.filter(({ disposition }) => disposition === "skipRow"));
    } else {
      skippedCells += rowIssues.length;
      issues.push(...rowIssues);
      rows.push({ location: record.location, cells });
      positions.push(rows.length + skippedRows);
    }
  }
  return {
    rows,
    positions,
    issues,
    preview: {
      previewId,
      sheet: selection.sheet,
      range: selection.range,
      columns,
      sample: rows.slice(0, Math.max(0, sampleLimit)),
      totals: { dataRows: selection.records.length, createdRows: rows.length, skippedRows, skippedCells },
      issues: issues.slice(0, ISSUE_LIMIT),
    },
  };
}

export { buildImportPlan };
