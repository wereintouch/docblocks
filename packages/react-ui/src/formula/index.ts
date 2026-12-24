/**
 * The reference formula's evaluator's surface (the subpath's stand, not
 * the package's runtime: the registry's data, the static validation and
 * the runtime's evaluation over the exact scalar and temporal domains).
 * The consumer's server evaluation stands authoritative — this surface
 * stands the playground's reference bridge and the tests, never a browser
 * fallback.
 */
import type {
  Expr,
  FormulaDiagnostic,
  FormulaRegistry,
  FormulaScalarType,
} from "../database/bridge/extensions/formulas";

import type { FormulaFieldSpec, FormulaSampleResult } from "./models";
import { FORMULA_REGISTRY_1 } from "./registry-1";

import { evaluateFormulaExpr } from "./evaluate";
import {
  compareScalars as compareScalarsOf,
  isCanonicalInteger as isCanonicalIntegerOf,
  isCanonicalNumeric as isCanonicalNumericOf,
} from "./scalar";
import { isCanonicalDate as isCanonicalDateOf, normalizeTimestamptz as normalizeTimestamptzOf } from "./temporal";
import { validateFormulaExpr } from "./validate";

/** A formula definition's static check over the registry's descriptors. */
function validateFormula(input: { expr: Expr; registry: FormulaRegistry; fields: readonly FormulaFieldSpec[] }): {
  resultType: FormulaScalarType | null;
  diagnostics: FormulaDiagnostic[];
} {
  return validateFormulaExpr(input);
}

/** One row's evaluation over a statically valid expression. */
function evaluateFormula(input: {
  expr: Expr;
  registry: FormulaRegistry;
  fields: readonly FormulaFieldSpec[];
  row: Readonly<Record<string, unknown>>;
  resultKind: FormulaScalarType;
}): FormulaSampleResult {
  return evaluateFormulaExpr(input);
}

export { FORMULA_REGISTRY_1, evaluateFormula, validateFormula };
export {
  compareScalarsOf as compareScalars,
  isCanonicalDateOf as isCanonicalDate,
  isCanonicalIntegerOf as isCanonicalInteger,
  isCanonicalNumericOf as isCanonicalNumeric,
  normalizeTimestamptzOf as normalizeTimestamptz,
};
export type { FormulaFieldSpec, FormulaSampleResult };
