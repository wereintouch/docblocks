import type { Column, Expr, FormulaDefinition, FormulaScalarType } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";
import { FORMULA_REGISTRY_1, validateFormula } from "docblocks-react-ui/formula";
import type { FormulaFieldSpec } from "docblocks-react-ui/formula";

import type { MemoryTable } from "./models";

const FORMULA_SCALAR_TYPES: ReadonlySet<string> = new Set<FormulaScalarType>([
  "text",
  "integer",
  "numeric",
  "boolean",
  "date",
  "timestamptz",
]);

function formulaColumns(table: MemoryTable): Column[] {
  return table.columns.filter((column) => column.formula !== undefined);
}

function formulaFieldSpecs(table: MemoryTable): FormulaFieldSpec[] {
  return table.columns
    .filter(
      (column) =>
        column.formula === undefined &&
        column.system === undefined &&
        column.reference === undefined &&
        FORMULA_SCALAR_TYPES.has(column.type)
    )
    .map((column) => ({ id: column.id, name: column.name, type: column.type as FormulaScalarType }));
}

function coerceDefinition(input: FormulaDefinition): FormulaDefinition | undefined {
  if (typeof input?.registryVersion !== "string" || input.registryVersion === "") return undefined;
  if (typeof input?.expr !== "object" || input.expr === null || Array.isArray(input.expr)) return undefined;
  return { expr: input.expr, registryVersion: input.registryVersion };
}

const UTF8_ENCODER = new TextEncoder();

function hasFormulaNodeKeys(node: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(node).length === keys.length && keys.every((key) => Object.hasOwn(node, key));
}

/** Checks raw node shape and budgets before canonicalizing a save request. */
function assertBoundedFormulaExpression(expression: unknown): void {
  const { maxDepth, maxNodes, maxLiteralBytes } = FORMULA_REGISTRY_1.limits;
  let count = 0;

  function visit(raw: unknown, depth: number): void {
    if (++count > maxNodes || depth > maxDepth) {
      throw new BridgeError("limit_exceeded", "The formula exceeds the expression limits.");
    }
    if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
      const node = raw as Record<string, unknown>;
      if (
        node.kind === "field" &&
        typeof node.columnId === "string" &&
        hasFormulaNodeKeys(node, ["kind", "columnId"])
      ) {
        return;
      }
      if (
        node.kind === "call" &&
        typeof node.fn === "string" &&
        Array.isArray(node.args) &&
        hasFormulaNodeKeys(node, ["kind", "fn", "args"])
      ) {
        for (const arg of node.args) visit(arg, depth + 1);
        return;
      }
      if (
        node.kind === "literal" &&
        typeof node.type === "string" &&
        FORMULA_SCALAR_TYPES.has(node.type) &&
        hasFormulaNodeKeys(node, ["kind", "type", "value"])
      ) {
        const { value } = node;
        if (typeof value === "string") {
          if (value.length > maxLiteralBytes || UTF8_ENCODER.encode(value).length > maxLiteralBytes) {
            throw new BridgeError("payload_too_large", "The formula exceeds the literal size limit.");
          }
          return;
        }
        if (value === null || typeof value === "boolean") return;
      }
    }
    throw new BridgeError("validation", "The formula has an invalid expression node.", {
      details: { reason: "invalid_expression" },
    });
  }

  visit(expression, 1);
}

function usedFieldIds(expr: Expr, out: Set<string> = new Set()): Set<string> {
  if (expr.kind === "field") out.add(expr.columnId);
  else if (expr.kind === "call") for (const arg of expr.args) usedFieldIds(arg, out);
  return out;
}

function assertFormulaColumnRestorable(table: MemoryTable, column: Column): void {
  if (column.formula === undefined) return;
  const { expr, registryVersion } = column.formula;
  const validation = validateFormula({ expr, registry: FORMULA_REGISTRY_1, fields: formulaFieldSpecs(table) });
  if (
    registryVersion !== FORMULA_REGISTRY_1.version ||
    validation.resultType !== column.type ||
    validation.diagnostics.length > 0
  ) {
    throw new BridgeError("conflict", "The formula no longer matches the current fields.", {
      details: { reason: "formula_dependency" },
    });
  }
}

function assertFormulaFieldUnreferenced(table: MemoryTable, columnId: string): void {
  const used = formulaColumns(table).some((column) => usedFieldIds(column.formula!.expr).has(columnId));
  if (used) {
    throw new BridgeError("conflict", "The field is used by a formula.", { details: { reason: "formula_dependency" } });
  }
}

export {
  assertBoundedFormulaExpression,
  assertFormulaColumnRestorable,
  assertFormulaFieldUnreferenced,
  coerceDefinition,
  formulaColumns,
  formulaFieldSpecs,
  usedFieldIds,
};
