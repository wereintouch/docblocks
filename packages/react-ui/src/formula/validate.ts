/**
 * The static formula validation over the registry's descriptors (the
 * bound-then-validate stand: the whole AST is checked before compilation,
 * including the dead branches and the unused tails). The kinds are the
 * static ones (the typed NULL literal's type, the non-selected branch's
 * type, every variadic argument's type). The limits are inclusive and
 * checked before compilation: the depth (the root stands 1), the nodes
 * (every occurrence counts) and the literal's bytes (each decoded string
 * literal's UTF-8 bytes). The diagnostics carry the child's index path
 * from the root where it stands.
 */
import type {
  Expr,
  FormulaDiagnostic,
  FormulaFunctionDescriptor,
  FormulaRegistry,
  FormulaScalarType,
} from "../database/bridge/extensions/formulas";
import type { FormulaFieldSpec } from "./models";
import { checkIntegerLiteral, checkNumericLiteral } from "./scalar";
import { isCanonicalDate, normalizeTimestamptz } from "./temporal";

interface ValidateFormulaInput {
  expr: Expr;
  registry: FormulaRegistry;
  fields: readonly FormulaFieldSpec[];
}

interface ValidateFormulaResult {
  resultType: FormulaScalarType | null;
  diagnostics: FormulaDiagnostic[];
}

/** The text literal's UTF-8 byte length (the decoded literal's stand). */
const UTF8_ENCODER = new TextEncoder();

function isKindCompatible(a: FormulaScalarType, b: FormulaScalarType): boolean {
  if (a === b) return true;
  return (a === "integer" && b === "numeric") || (a === "numeric" && b === "integer");
}

/** The `common` inference: the identical kind over the matched kinds, else
 * the numeric over the allowed integer/numeric mix. */
function commonInference(kinds: readonly (FormulaScalarType | null)[]): FormulaScalarType | null {
  const known = kinds.filter((kind): kind is FormulaScalarType => kind !== null);
  if (known.length === 0) return null;
  const first = known[0]!;
  if (known.every((kind) => kind === first)) return first;
  return known.every((kind) => kind === "integer" || kind === "numeric") ? "numeric" : null;
}

function checkLiteral(node: { type: FormulaScalarType; value: unknown }): FormulaScalarType | null {
  if (node.value === null) return node.type;
  switch (node.type) {
    case "text":
      if (typeof node.value !== "string") return null;
      return UTF8_ENCODER.encode(node.value).length > 4_096 ? null : node.type;
    case "integer":
      return typeof node.value === "string" && checkIntegerLiteral(node.value) === "ok" ? node.type : null;
    case "numeric":
      return typeof node.value === "string" && checkNumericLiteral(node.value) === "ok" ? node.type : null;
    case "boolean":
      return typeof node.value === "boolean" ? node.type : null;
    case "date":
      return typeof node.value === "string" && isCanonicalDate(node.value) ? node.type : null;
    case "timestamptz":
      return typeof node.value === "string" && normalizeTimestamptz(node.value) !== undefined ? node.type : null;
  }
}

function literalDiagnostic(node: { type: FormulaScalarType; value: unknown }): string {
  if (typeof node.value !== "string") return "invalid_scalar";
  if (node.type === "text" && UTF8_ENCODER.encode(node.value).length > 4_096) return "payload_too_large";
  if (node.type === "integer") return checkIntegerLiteral(node.value);
  if (node.type === "numeric") return checkNumericLiteral(node.value);
  return "invalid_scalar";
}

function validateFormulaExpr(input: ValidateFormulaInput): ValidateFormulaResult {
  const { expr, registry, fields } = input;
  const fieldsById = new Map(fields.map((field) => [field.id, field]));
  const diagnostics: FormulaDiagnostic[] = [];
  const report = (code: string, path?: number[]) => {
    diagnostics.push(path === undefined ? { code } : { code, path });
  };
  let nodes = 0;
  let limitReported = false;
  let depthReported = false;

  function visit(node: Expr, depth: number, path: number[]): FormulaScalarType | null {
    nodes += 1;
    if (nodes > registry.limits.maxNodes) {
      if (!limitReported) {
        limitReported = true;
        report("limit_exceeded", path);
      }
      return null;
    }
    if (depth > registry.limits.maxDepth) {
      if (!depthReported) {
        depthReported = true;
        report("limit_exceeded", path);
      }
    }
    switch (node.kind) {
      case "field": {
        const field = fieldsById.get(node.columnId);
        if (field === undefined) {
          report("invalid_field_ref", path);
          return null;
        }
        return field.type;
      }
      case "literal": {
        const kind = checkLiteral(node);
        if (kind === null) report(literalDiagnostic(node), path);
        return kind;
      }
      case "call":
        return visitCall(node, depth, path);
    }
  }

  function argumentSpec(
    descriptor: FormulaFunctionDescriptor,
    index: number
  ): { types: readonly FormulaScalarType[]; compatibleWith?: number } {
    return index < descriptor.arguments.length
      ? descriptor.arguments[index]!
      : (descriptor.restArgument ?? descriptor.arguments[descriptor.arguments.length - 1]!);
  }

  function visitCall(node: Extract<Expr, { kind: "call" }>, depth: number, path: number[]): FormulaScalarType | null {
    const descriptor = registry.functions.find((entry) => entry.id === node.fn);
    if (descriptor === undefined) {
      // The registry in force does not describe the function: the unknown's
      // id stands the version's rejection, the children stand their own
      // checks (the limits and the literals').
      report("unsupported_registry_version", path);
      node.args.forEach((arg, index) => visit(arg, depth + 1, [...path, index]));
      return null;
    }
    const withinArity =
      node.args.length >= descriptor.arity.min &&
      (descriptor.arity.max === null || node.args.length <= descriptor.arity.max);
    const kinds = node.args.map((arg, index) => visit(arg, depth + 1, [...path, index]));
    if (!withinArity) {
      report("invalid_arity", path);
      return null;
    }
    node.args.forEach((_, index) => {
      const kind = kinds[index]!;
      if (kind === null) return;
      const spec = argumentSpec(descriptor, index);
      if (!spec.types.includes(kind)) {
        report("invalid_argument_type", [...path, index]);
        return;
      }
      const compatibleWith = spec.compatibleWith;
      if (compatibleWith === undefined) return;
      const referencedKind = kinds[compatibleWith];
      if (referencedKind === undefined || referencedKind === null || isKindCompatible(kind, referencedKind)) return;
      if (descriptor.id === "if") report("incompatible_branch_types", path);
      else report("incompatible_argument_types", [...path, index]);
    });
    switch (descriptor.result.kind) {
      case "fixed":
        return descriptor.result.type;
      case "argument":
        return kinds[descriptor.result.index] ?? null;
      case "common": {
        const scope: (FormulaScalarType | null)[] =
          descriptor.result.arguments === "all"
            ? kinds.map((kind) => kind ?? null)
            : descriptor.result.arguments.map((index) => kinds[index] ?? null);
        return commonInference(scope);
      }
    }
  }

  const inferred = visit(expr, 1, []);
  // The rejected expression stands no trustworthy result's type: the
  // preview's `resultType` is null over the diagnostic's stand.
  const resultType = diagnostics.length > 0 ? null : inferred;
  return { resultType, diagnostics };
}

export { validateFormulaExpr };
export type { ValidateFormulaInput, ValidateFormulaResult };
