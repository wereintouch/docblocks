/**
 * The in-memory bridge's formulas extension (the registry-1 reference
 * stand, the `formulaV1` capability): the registry's surface, the static
 * validation + the preview over the live rows, and the `saveFormula`'s
 * create / replace over the idempotent envelope's commit. The computed
 * cell stands DERIVED over the read (the wire's row stands the evaluated
 * value + the cell's error) and is never stored; the ordinary cell's write
 * into a computed column rejects `validation` / `computed_column_read_only`.
 */
import type {
  Column,
  FormulaPreview,
  FormulaSample,
  FormulasExtension,
  MutationContext,
  MutationReceipt,
  Reversible,
} from "docblocks-react-ui";
import { BridgeError, toBridgeError } from "docblocks-react-ui";
import {
  FORMULA_REGISTRY_1,
  evaluateFormula,
  isCanonicalDate,
  isCanonicalInteger,
  isCanonicalNumeric,
  normalizeTimestamptz,
  validateFormula,
} from "docblocks-react-ui/formula";
import type { Expr, FormulaDefinition, FormulaScalarType } from "docblocks-react-ui";
import type { FormulaFieldSpec, FormulaSampleResult } from "docblocks-react-ui/formula";

import { noOpReceipt } from "./core";
import type { MemoryBridgeCore } from "./core";
import type { MemoryRow, MemoryTable } from "./models";
import { assertCas, liveRows, nextRevision } from "./rows";
import { columnIdAt, cloneTableCheckpoint, reindexColumns, restoreTableCheckpoint } from "./schema";
import { deepEqual, clone } from "./utils";

/** The exact-v1's scalar domain (the field's reference's and the result's
 *  types stand this closed set). */
const FORMULA_SCALAR_TYPES: readonly FormulaScalarType[] = [
  "text",
  "integer",
  "numeric",
  "boolean",
  "date",
  "timestamptz",
];
const FORMULA_SCALAR_SET: ReadonlySet<string> = new Set(FORMULA_SCALAR_TYPES);

/** The preview's sample budget (the leading live rows). */
const PREVIEW_SAMPLE_LIMIT = 100;

function isFormulaScalarType(value: string): value is FormulaScalarType {
  return FORMULA_SCALAR_SET.has(value);
}

/** The table's computed columns (the `formula`'s definition's stand). */
function formulaColumns(table: MemoryTable): Column[] {
  return table.columns.filter((column) => column.formula !== undefined);
}

/** The formula's ordinary fields: the plain (non-computed, non-system)
 *  columns over the exact-v1's scalar set (the reference / the non-scalar
 *  columns take no field's reference — the `invalid_field_ref`'s stand). */
function formulaFieldSpecs(table: MemoryTable): FormulaFieldSpec[] {
  return table.columns
    .filter(
      (column) =>
        column.formula === undefined && column.system === undefined && isFormulaScalarType(column.type)
    )
    .map((column) => ({ id: column.id, name: column.name, type: column.type as FormulaScalarType }));
}

/** The definition's guard: the `registryVersion`'s string + the AST's
 *  plain object (the non-object's stand is the `validation`'s reject). */
function coerceDefinition(input: FormulaDefinition): FormulaDefinition | undefined {
  if (typeof input?.registryVersion !== "string" || input.registryVersion === "") return undefined;
  if (typeof input?.expr !== "object" || input.expr === null || Array.isArray(input.expr)) return undefined;
  return { expr: input.expr, registryVersion: input.registryVersion };
}

/** The AST's used field ids (the deduped set). */
function usedFieldIds(expr: Expr, out: Set<string> = new Set()): Set<string> {
  if (expr.kind === "field") out.add(expr.columnId);
  else if (expr.kind === "call") for (const arg of expr.args) usedFieldIds(arg, out);
  return out;
}

/** The stored cell's stand over a formula's field: the canonical scalar
 *  (the reference evaluator's domain) or the NULL. The out-of-domain's
 *  magnitude / scale stands `numeric_overflow`, the malformed's value the
 *  `invalid_scalar` (the stored cell's typed stand over the exact-v1
 *  scalar profile). */
function cellToFieldStand(
  type: FormulaScalarType,
  raw: unknown
): { value: string | boolean | null; error?: "invalid_scalar" | "numeric_overflow" } {
  if (raw === undefined || raw === null) return { value: null };
  if (type === "text") {
    return typeof raw === "string" ? { value: raw } : { value: null, error: "invalid_scalar" };
  }
  if (type === "boolean") {
    return typeof raw === "boolean" ? { value: raw } : { value: null, error: "invalid_scalar" };
  }
  if (type === "date") {
    return typeof raw === "string" && isCanonicalDate(raw) ? { value: raw } : { value: null, error: "invalid_scalar" };
  }
  if (type === "timestamptz") {
    const normalized = typeof raw === "string" ? normalizeTimestamptz(raw) : undefined;
    return normalized !== undefined ? { value: normalized } : { value: null, error: "invalid_scalar" };
  }
  // The integer / the numeric: the stored stand is the canonical string
  // (the JSON number's canonicalization — the number's exponent form stands
  // out of the exact domain).
  let text: string | undefined;
  if (typeof raw === "string") text = raw;
  else if (typeof raw === "number" && Number.isFinite(raw)) {
    if (type === "integer") {
      text =
        Number.isInteger(raw) && Math.abs(raw) <= Number.MAX_SAFE_INTEGER ? String(BigInt(raw)) : undefined;
    } else {
      const shortest = String(raw);
      text = /[eE]/.test(shortest) ? undefined : shortest;
    }
  }
  if (text === undefined) return { value: null, error: "invalid_scalar" };
  if (type === "integer") {
    if (!/^[+-]?\d+$/.test(text)) return { value: null, error: "invalid_scalar" };
    return isCanonicalInteger(text) ? { value: text } : { value: null, error: "numeric_overflow" };
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return { value: null, error: "invalid_scalar" };
  return isCanonicalNumeric(text) ? { value: text } : { value: null, error: "numeric_overflow" };
}

/** One computed cell's stand over the row: the canonical value or the null
 *  + the error's code (the field's stand's error propagates, then the
 *  evaluator's own stand). */
function evaluateFormulaOverRow(
  table: MemoryTable,
  row: MemoryRow,
  definition: FormulaDefinition,
  resultKind: FormulaScalarType
): FormulaSampleResult {
  const fields = formulaFieldSpecs(table);
  const validation = validateFormula({ expr: definition.expr, registry: FORMULA_REGISTRY_1, fields });
  if (validation.diagnostics.length > 0 || validation.resultType === null) {
    // A saved column's formula is statically valid; a malformed stand (the
    // preview's transient input over a drifted schema) stands the
    // expression's error.
    return { value: null, error: { code: validation.diagnostics[0]?.code ?? "invalid_expression" } };
  }
  const columnsById = new Map(table.columns.map((column) => [column.id, column]));
  const cleanRow: Record<string, unknown> = {};
  for (const fieldId of usedFieldIds(definition.expr)) {
    const fieldColumn = columnsById.get(fieldId);
    if (fieldColumn === undefined) return { value: null, error: { code: "invalid_field_ref" } };
    const stand = cellToFieldStand(
      fieldColumn.type as FormulaScalarType,
      row.cells[fieldId]
    );
    if (stand.error !== undefined) return { value: null, error: { code: stand.error } };
    if (stand.value !== null) cleanRow[fieldId] = stand.value;
  }
  return evaluateFormula({
    expr: definition.expr,
    registry: FORMULA_REGISTRY_1,
    fields,
    row: cleanRow,
    resultKind,
  });
}

/** The table's computed cell stand (the wire's row's cells + the
 *  `cellErrors`'s entries). */
function computedCellStands(table: MemoryTable, row: MemoryRow): { cells: Record<string, unknown>; errors: Record<string, { code: string }> } {
  const cells: Record<string, unknown> = {};
  const errors: Record<string, { code: string }> = {};
  for (const column of formulaColumns(table)) {
    const stand = evaluateFormulaOverRow(
      table,
      row,
      { expr: column.formula!.expr, registryVersion: column.formula!.registryVersion },
      column.type as FormulaScalarType
    );
    cells[column.id] = stand.value;
    if (stand.error !== undefined) errors[column.id] = stand.error;
  }
  return { cells, errors };
}

function createFormulasExtension(core: MemoryBridgeCore): FormulasExtension {
  return {
    async getFormulaRegistry() {
      return clone(FORMULA_REGISTRY_1);
    },

    async previewFormula(tableId: string, input: FormulaDefinition & { columnId?: string }): Promise<FormulaPreview> {
      const table = core.tableOf(tableId);
      const definition = coerceDefinition(input);
      if (definition === undefined) {
        throw new BridgeError(
          "validation",
          "The formula definition requires the expr and the non-empty registryVersion."
        );
      }
      const fields = formulaFieldSpecs(table);
      const validation = validateFormula({ expr: definition.expr, registry: FORMULA_REGISTRY_1, fields });
      const samples: FormulaSample[] = [];
      if (validation.diagnostics.length === 0 && validation.resultType !== null) {
        for (const row of liveRows(table).slice(0, PREVIEW_SAMPLE_LIMIT)) {
          const stand = evaluateFormulaOverRow(table, row, definition, validation.resultType);
          samples.push(
            stand.error !== undefined
              ? { rowId: row.id, value: null, error: stand.error }
              : { rowId: row.id, value: stand.value as string | boolean | null }
          );
        }
      }
      return { resultType: validation.resultType, samples, diagnostics: validation.diagnostics };
    },

    async saveFormula(
      tableId: string,
      input: FormulaDefinition & { columnId?: string; name: string; expectedSchemaRevision: string },
      ctx: MutationContext
    ): Promise<MutationReceipt<Reversible>> {
      const table = core.tableOf(tableId);
      const name = typeof input?.name === "string" ? input.name : "";
      if (name.trim() === "") {
        throw new BridgeError("validation", "The formula column's name must be a non-empty string.");
      }
      const definition = coerceDefinition(input);
      if (definition === undefined) {
        throw new BridgeError(
          "validation",
          "The formula definition requires the expr and the non-empty registryVersion."
        );
      }
      const validation = validateFormula({
        expr: definition.expr,
        registry: FORMULA_REGISTRY_1,
        fields: formulaFieldSpecs(table),
      });
      if (validation.diagnostics.length > 0 || validation.resultType === null) {
        const code = validation.diagnostics[0]?.code ?? "invalid_expression";
        throw new BridgeError("validation", `The formula is invalid (${code}).`, { details: { reason: code } });
      }
      const resultType = validation.resultType;
      const fingerprint = core.fingerprintOf("saveFormula", {
        tableId,
        columnId: input.columnId ?? null,
        name: input.name,
        formula: definition,
        expectedSchemaRevision: input.expectedSchemaRevision ?? null,
      });
      return core.idempotent(ctx, fingerprint, (stageCommit) => {
        const checkpoint = cloneTableCheckpoint(table);
        try {
          assertCas(
            table.schemaRevision,
            input.expectedSchemaRevision,
            (code, message) => {
              throw new BridgeError(code, message);
            },
            "the table's schema"
          );
          if (input.columnId === undefined) {
            const column: Column = {
              id: columnIdAt(table.id, ++table.nextColumnSeq),
              name,
              type: resultType,
              position: table.columns.length,
              nullable: true,
              revision: nextRevision(table),
              formula: { expr: clone(definition.expr), registryVersion: definition.registryVersion },
            };
            table.columns.push(column);
            reindexColumns(table);
            table.schemaRevision = nextRevision(table);
            const wire = clone(column);
            return stageCommit(table, { reversible: true }, { [column.id]: column.revision }, [
              { type: "field.created", payload: { column: wire, schemaRevision: table.schemaRevision } },
            ]);
          }
          const column = table.columns.find((entry) => entry.id === input.columnId);
          if (column === undefined) {
            throw new BridgeError("invalid_column", `The column "${input.columnId}" is unknown.`);
          }
          if (column.formula === undefined) {
            throw new BridgeError("validation", `The column "${column.name}" is not a formula column.`);
          }
          if (column.system !== undefined) {
            throw new BridgeError("validation", `The column "${column.name}" is a system column and takes no formula.`);
          }
          if (column.reference !== undefined) {
            throw new BridgeError("validation", `The column "${column.name}" is a reference column and takes no formula.`);
          }
          // The no-op's stand: the identical definition's commit stands the
          // no-op's receipt (no envelope, no head's advance).
          if (deepEqual(column.formula!.expr, definition.expr) && column.formula!.registryVersion === definition.registryVersion) {
            return noOpReceipt(ctx, table, { reversible: true });
          }
          // The type change's stand: the computed column's type follows the
          // expression's inference (the client's filter's clear stands the
          // conversion's stand — the schema's event carries the new type).
          column.formula = { expr: clone(definition.expr), registryVersion: definition.registryVersion };
          if (column.type !== resultType) {
            column.type = resultType;
            column.nullable = true;
          }
          column.revision = nextRevision(table);
          table.schemaRevision = nextRevision(table);
          const wire = clone(column);
          return stageCommit(table, { reversible: true }, { [column.id]: column.revision }, [
            { type: "field.updated", payload: { column: wire, schemaRevision: table.schemaRevision } },
          ]);
        } catch (error) {
          restoreTableCheckpoint(table, checkpoint);
          throw toBridgeError(error);
        }
      });
    },
  };
}

export { computedCellStands, createFormulasExtension, formulaColumns };
