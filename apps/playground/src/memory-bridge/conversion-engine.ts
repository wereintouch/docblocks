import type {
  Column,
  ConversionIssue,
  ConversionPreview,
  ConversionSample,
  ConversionsExtension,
} from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { conversionOptions, planConversion } from "./conversion-plan";
import type { ConversionConverter, ConversionPlan } from "./conversion-plan";
import { commitConversion, conversionFormulaDependencies } from "./conversion-reversal";
import type { ConvertedCells } from "./conversion-reversal";
import type { MemoryBridgeCore } from "./core";
import { randomKeyBytes } from "./cursor";
import { REVERSIBLE } from "./history";
import type { MemoryTable } from "./models";
import { physicalOrder } from "./rows";
import { repairFilters, reverseFilters, viewDependencies } from "./views/repair";

const CONVERSION_PREVIEW_TTL_MS = 10 * 60 * 1000;
const CONVERSION_SAMPLE_LIMIT = 100;
const CONVERSION_ISSUE_LIMIT = 100;

interface StoredConversionPreview {
  tableId: string;
  columnId: string;
  columnRevision: string;
  asOfSeq: number;
  plan: ConversionPlan;
  invalidCount: number;
  blocking: boolean;
  expiresAt: number;
}

function conversionColumn(table: MemoryTable, columnId: string): Column {
  const column = table.columns.find(({ id }) => id === columnId);
  if (column === undefined) throw new BridgeError("invalid_column", "The column is unknown.");
  return column;
}

function staleConversionPreview(): BridgeError {
  return new BridgeError("conflict", "The conversion preview is no longer current. Preview the conversion again.", {
    details: { reason: "stale_conversion_preview" },
  });
}

function inspectConversion(
  table: MemoryTable,
  target: Column,
  convert: ConversionConverter,
  keepCells: boolean
): Pick<ConversionPreview, "samples" | "issues" | "invalidCount"> & { cells: ConvertedCells } {
  const samples: ConversionSample[] = [];
  const issues: ConversionIssue[] = [];
  const cells = new Map<string, { before: unknown; after: unknown }>();
  let invalidCount = 0;
  for (const row of physicalOrder(table)) {
    const raw = row.cells[target.id];
    const result = raw === undefined || raw === null ? { before: null, value: null } : convert(raw);
    const reason =
      "reason" in result
        ? result.reason
        : result.value === null && raw !== undefined && !target.nullable
          ? "null_not_allowed"
          : typeof result.value === "string" &&
              result.value.startsWith("-") &&
              target.numberDisplay?.allowNegative === false
            ? "negative_not_allowed"
            : undefined;
    if (reason !== undefined) {
      invalidCount++;
      if (issues.length < CONVERSION_ISSUE_LIMIT) issues.push({ rowId: row.id, reason });
    }
    if (reason !== undefined || "reason" in result) continue;
    if (keepCells) cells.set(row.id, { before: raw, after: raw === undefined ? undefined : result.value });
    if (!keepCells && row.deletedAt === null && samples.length < CONVERSION_SAMPLE_LIMIT) {
      const copySampleValue = (value: unknown) => (Array.isArray(value) ? [...value] : value);
      samples.push({ rowId: row.id, before: copySampleValue(result.before), after: copySampleValue(result.value) });
    }
  }
  return { cells, samples, invalidCount, issues };
}

function buildConversions(core: MemoryBridgeCore, ownerId?: string): ConversionsExtension {
  const previews = new Map<string, StoredConversionPreview>();
  return {
    async getConversionOptions(tableId, columnId) {
      const column = conversionColumn(core.tableOf(tableId), columnId);
      return {
        targets: conversionOptions(column),
        revision: column.revision,
      };
    },

    async previewConversion(tableId, columnId, input) {
      const table = core.tableOf(tableId);
      const column = conversionColumn(table, columnId);
      const plan = planConversion(core, table, column, input?.target, input?.timezone);
      const { samples, issues, invalidCount } = inspectConversion(table, plan.target, plan.convert, false);
      const dependencies = conversionFormulaDependencies(table, plan.target);
      const now = Date.now();
      for (const [id, preview] of previews) if (now >= preview.expiresAt) previews.delete(id);
      const previewId = Array.from(randomKeyBytes(), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const columnRevision = column.revision;
      const asOfSeq = table.headSeq;
      previews.set(previewId, {
        tableId,
        columnId,
        columnRevision,
        asOfSeq,
        plan,
        invalidCount,
        blocking: dependencies.some(({ blocking }) => blocking),
        expiresAt: now + CONVERSION_PREVIEW_TTL_MS,
      });
      return {
        previewId,
        columnRevision,
        asOfSeq,
        samples,
        issues,
        invalidCount,
        dependencies: [...dependencies, ...viewDependencies(core, tableId, columnId, ownerId)],
      };
    },

    async applyConversion(tableId, columnId, input, ctx) {
      const table = core.tableOf(tableId);
      const previewId = input?.previewId;
      const fingerprint = core.fingerprintOf("applyConversion", {
        tableId,
        columnId,
        previewId,
        expectedRevision: ctx.expectedRevision,
      });
      return core.idempotent(ctx, fingerprint, (stageCommit) => {
        const preview = previews.get(previewId);
        const column = table.columns.find(({ id }) => id === columnId);
        if (
          preview === undefined ||
          preview.tableId !== tableId ||
          preview.columnId !== columnId ||
          Date.now() >= preview.expiresAt ||
          preview.asOfSeq !== table.headSeq ||
          preview.columnRevision !== column?.revision ||
          (ctx.expectedRevision !== undefined && ctx.expectedRevision !== column.revision) ||
          preview.plan.isCurrent?.() === false
        ) {
          throw staleConversionPreview();
        }
        if (preview.blocking) {
          throw new BridgeError("validation", "A formula is incompatible with the new type.", {
            details: { reason: "formula_dependency" },
          });
        }
        const { target, convert, publishCatalog } = preview.plan;
        const { cells, invalidCount } = inspectConversion(table, target, convert, true);
        if (preview.invalidCount > 0 || invalidCount > 0) {
          throw new BridgeError("validation", "Some values cannot be converted to the new type.", {
            details: { reason: "invalid_conversion_values" },
          });
        }
        publishCatalog?.();
        const { revisions, events, next } = commitConversion(core.tables, table, column, target, cells);
        const repairs = repairFilters(core, tableId, columnId);
        const receipt = stageCommit(table, REVERSIBLE, revisions, events);
        core.history.register(tableId, ctx.operationId, reverseFilters(core, tableId, columnId, repairs, next));
        previews.delete(previewId);
        return receipt;
      });
    },
  };
}

export { buildConversions };
