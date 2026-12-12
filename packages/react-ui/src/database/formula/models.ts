import type { Expr, FormulaFunctionId } from "../bridge";

interface FormulaParserField {
  name: string;
  columnId: string;
}

type FormulaParserDiagnosticCode = "syntax" | "unknown_field" | "unknown_function" | "invalid_literal";

interface FormulaParseDiagnostic {
  code: FormulaParserDiagnosticCode;
  message: string;
  /** Zero-based character offset of the offending token. */
  position?: number;
}

/** `fieldsUsed` reports distinct labels in appearance order, including for fields referenced by ID. */
type FormulaParseResult =
  { ok: true; expr: Expr; fieldsUsed: string[] } | { ok: false; diagnostics: FormulaParseDiagnostic[] };

interface ParseFormulaTextOptions {
  fields: readonly FormulaParserField[];
  registryFunctions: readonly FormulaFunctionId[];
}

export type {
  FormulaParseDiagnostic,
  FormulaParseResult,
  FormulaParserDiagnosticCode,
  FormulaParserField,
  ParseFormulaTextOptions,
};
