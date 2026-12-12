/**
 * The reference formula evaluator's own types: the field's spec (the row's
 * ordinary field registry the static validation and the evaluation stand
 * over) and the evaluated sample's result. The AST, the registry, the
 * diagnostic and the wire sample's shapes come from the public bridge's
 * formula extension — the evaluator re-exports none of them.
 */
import type { FormulaScalarType } from "../database/bridge/extensions/formulas";

/** An ordinary (non-computed, non-system) field of the evaluated row. */
interface FormulaFieldSpec {
  id: string;
  name: string;
  type: FormulaScalarType;
}

/** One evaluated row's result: the canonical value or null + the error's code. */
interface FormulaSampleResult {
  value: string | boolean | null;
  error?: { code: string };
}

export type { FormulaFieldSpec, FormulaSampleResult };
