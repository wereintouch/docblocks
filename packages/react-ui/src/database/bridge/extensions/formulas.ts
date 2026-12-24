import type { MutationContext, MutationReceipt } from "../event-types";
import type { Column, Id, IsoInstant, Revision } from "../wire-types";
import type { Reversible } from "./history";

type FormulaFunctionId =
  | "add"
  | "sub"
  | "mul"
  | "div"
  | "round"
  | "eq"
  | "ne"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "if"
  | "concat"
  | "is_empty"
  | "coalesce";

interface FormulaLiteralValues {
  text: string;
  /** Canonical base-10 string in the signed 64-bit range, with no fractional part. */
  integer: string;
  /** Canonical decimal string, at most 1,000 digits (including a leading zero before the decimal) and scale 128. */
  numeric: string;
  boolean: boolean;
  /** An ISO calendar date. */
  date: string;
  timestamptz: IsoInstant;
}

type FormulaScalarType = keyof FormulaLiteralValues;

/** In `exact-v1`, numeric literals use the same encoding as ordinary and computed numeric cells.
 * JSON numbers, whitespace, a leading plus, exponents, leading zeros, negative zero and trailing fractional zeros are invalid. */
type FormulaLiteral = {
  [T in FormulaScalarType]: { kind: "literal"; type: T; value: FormulaLiteralValues[T] | null };
}[FormulaScalarType];

/** Field references point to ordinary fields in the current row. */
type Expr =
  { kind: "field"; columnId: Id } | FormulaLiteral | { kind: "call"; fn: FormulaFunctionId; args: readonly Expr[] };

interface FormulaDefinition {
  expr: Expr;
  registryVersion: string;
}

interface FormulaArgumentDescriptor {
  types: readonly FormulaScalarType[];
  /** Zero-based index of an argument whose type must be compatible with this one. */
  compatibleWith?: number;
}

type FormulaResultInference =
  | { kind: "fixed"; type: FormulaScalarType }
  | { kind: "argument"; index: number }
  | { kind: "common"; arguments: readonly number[] | "all" };

type FormulaNullBehavior =
  | { kind: "propagate" | "asEmptyText" | "testEmpty" | "firstNonNull" }
  | { kind: "branch"; nullCondition: "then" | "else" | "null" };

interface FormulaCellError {
  /** Arithmetic is exact; division rounds half away from zero to at most 18 fractional digits.
   * A result outside its scalar domain has code `numeric_overflow`. */
  code: string;
}

interface FormulaFunctionDescriptor {
  id: FormulaFunctionId;
  /** Inclusive bounds. A null maximum denotes a variadic signature. */
  arity: { min: number; max: number | null };
  arguments: readonly FormulaArgumentDescriptor[];
  restArgument?: FormulaArgumentDescriptor;
  result: FormulaResultInference;
  nullBehavior: FormulaNullBehavior;
  errors: readonly FormulaCellError[];
}

interface FormulaRegistry {
  version: string;
  functions: readonly FormulaFunctionDescriptor[];
  /** Inclusive limits, checked before compilation. */
  limits: {
    /** 32 in DBX/1; the root has depth 1. */
    maxDepth: number;
    /** 256 in DBX/1; every node occurrence counts, including the root. */
    maxNodes: number;
    /** 4,096 in DBX/1, measured on each decoded string literal in UTF-8 bytes. */
    maxLiteralBytes: number;
  };
}

interface FormulaDiagnostic {
  code: string;
  /** Child argument indices from the root to the expression with the issue. */
  path?: readonly number[];
  message?: string;
}

type FormulaSample = { rowId: Id } & (
  { value: FormulaLiteralValues[FormulaScalarType] | null; error?: never } | { value: null; error: FormulaCellError }
);

interface FormulaPreview {
  /** Null when the expression does not have an inferred type. */
  resultType: FormulaScalarType | null;
  samples: readonly FormulaSample[];
  diagnostics: readonly FormulaDiagnostic[];
}

/** Computed columns are read-only and use the expression's inferred type. */
interface FormulaColumn extends Column {
  type: FormulaScalarType;
  formula: FormulaDefinition;
}

interface FormulasExtension {
  getFormulaRegistry(): Promise<FormulaRegistry>;
  previewFormula(tableId: Id, input: FormulaDefinition & { columnId?: Id }): Promise<FormulaPreview>;
  /** Omit columnId to create a formula column; supply it to replace a formula. */
  saveFormula(
    tableId: Id,
    input: FormulaDefinition & { columnId?: Id; name: string; expectedSchemaRevision: Revision },
    ctx: MutationContext
  ): Promise<MutationReceipt<Reversible>>;
}

export type {
  Expr,
  FormulaArgumentDescriptor,
  FormulaCellError,
  FormulaColumn,
  FormulaDefinition,
  FormulaDiagnostic,
  FormulaFunctionDescriptor,
  FormulaFunctionId,
  FormulaLiteral,
  FormulaNullBehavior,
  FormulaPreview,
  FormulaRegistry,
  FormulaResultInference,
  FormulaSample,
  FormulaScalarType,
  FormulasExtension,
};
