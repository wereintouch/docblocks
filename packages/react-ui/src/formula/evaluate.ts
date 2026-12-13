/**
 * The reference formula's runtime evaluation (the descriptor-driven stand:
 * the registry's null behavior and the function's arithmetic, no second
 * list). The children stand left to right over the eager functions, the
 * first child's error stands; `if` evaluates the condition and then only
 * the selected branch (the NULL's condition stands the else, the errored
 * condition stands neither), and `coalesce` stands the first non-NULL or
 * error. Over the error-free children, the propagate's NULL stands before
 * the function's own arithmetic or checks (the `div(NULL, 0)`'s stand).
 * An evaluated child's error propagates through any function.
 */
import type { Expr, FormulaRegistry, FormulaScalarType } from "../database/bridge/extensions/formulas";
import type { FormulaFieldSpec, FormulaSampleResult } from "./models";
import {
  compareDecimals,
  compareScalars,
  decimalArithmetic,
  decimalDivision,
  decimalRound,
  integerArithmetic,
  isCanonicalInteger,
  isCanonicalNumeric,
  isRoundScaleInBounds,
  parseDecimal,
} from "./scalar";
import { compareTimestamptz, dateToDays, isCanonicalDate, normalizeTimestamptz } from "./temporal";

interface EvaluateFormulaInput {
  expr: Expr;
  registry: FormulaRegistry;
  fields: readonly FormulaFieldSpec[];
  /** The row's ordinary cells (the field id's stand the stored value). */
  row: Readonly<Record<string, unknown>>;
  /** The static result's kind (the validation's inference) — the
   * all-NULL's result and the timestamptz's normalization stand it. */
  resultKind: FormulaScalarType;
}

/** An evaluated node: the static kind + the value or the error. */
interface NodeResult {
  kind: FormulaScalarType;
  value: string | boolean | null;
  error?: { code: string };
}

/** The code point's lexicographic comparison (the scalar value's stand, no
 * locale, no case folding, no Unicode normalization). */
function compareText(a: string, b: string): number {
  const pointsA = Array.from(a);
  const pointsB = Array.from(b);
  const length = Math.min(pointsA.length, pointsB.length);
  for (let index = 0; index < length; index += 1) {
    const pointA = pointsA[index]!;
    const pointB = pointsB[index]!;
    if (pointA < pointB) return -1;
    if (pointA > pointB) return 1;
  }
  return pointsA.length - pointsB.length;
}

function compareKinds(kind: FormulaScalarType, a: string, b: string): number {
  switch (kind) {
    case "text":
      return compareText(a, b);
    case "boolean":
      return Number(a === "true") - Number(b === "true");
    case "integer":
      return Number(BigInt(a) - BigInt(b) > 0n) - Number(BigInt(a) - BigInt(b) < 0n);
    case "date":
      return Number(dateToDays(a) > dateToDays(b)) - Number(dateToDays(a) < dateToDays(b));
    case "timestamptz":
      return compareTimestamptz(a, b);
    case "numeric":
      return compareDecimals(parseDecimal(a)!, parseDecimal(b)!);
  }
}

function evaluateFormulaExpr(input: EvaluateFormulaInput): FormulaSampleResult {
  const { expr, registry, fields, row } = input;
  const fieldsById = new Map(fields.map((field) => [field.id, field]));
  const descriptors = new Map(registry.functions.map((descriptor) => [descriptor.id, descriptor]));

  function fieldValue(field: FormulaFieldSpec): NodeResult {
    const raw = row[field.id];
    if (raw === undefined || raw === null) return { kind: field.type, value: null };
    if (field.type === "text") {
      return typeof raw === "string"
        ? { kind: field.type, value: raw }
        : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
    }
    if (field.type === "boolean") {
      return typeof raw === "boolean"
        ? { kind: field.type, value: raw }
        : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
    }
    const text = typeof raw === "string" ? raw : undefined;
    switch (field.type) {
      case "integer":
        return text !== undefined && isCanonicalInteger(text)
          ? { kind: field.type, value: text }
          : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
      case "numeric":
        return text !== undefined && isCanonicalNumeric(text)
          ? { kind: field.type, value: text }
          : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
      case "date":
        return text !== undefined && isCanonicalDate(text)
          ? { kind: field.type, value: text }
          : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
      case "timestamptz":
        return text !== undefined && normalizeTimestamptz(text) !== undefined
          ? { kind: field.type, value: text }
          : { kind: field.type, value: null, error: { code: "invalid_scalar" } };
      default:
        return { kind: field.type, value: null, error: { code: "invalid_scalar" } };
    }
  }

  function evaluateFormula(node: Expr): NodeResult {
    switch (node.kind) {
      case "field": {
        const field = fieldsById.get(node.columnId);
        return field === undefined
          ? { kind: "text", value: null, error: { code: "invalid_field_ref" } }
          : fieldValue(field);
      }
      case "literal":
        return { kind: node.type, value: node.value === null ? null : node.value };
      case "call": {
        const descriptor = descriptors.get(node.fn);
        if (descriptor === undefined) {
          return { kind: "text", value: null, error: { code: "unsupported_registry_version" } };
        }
        switch (descriptor.id) {
          case "if":
            return evaluateIf(node);
          case "coalesce":
            return evaluateCoalesce(node);
          case "is_empty": {
            const child = evaluateFormula(node.args[0]!);
            if (child.error !== undefined) return child;
            return { kind: "boolean", value: child.value === null || child.value === "" };
          }
          case "concat": {
            const values: string[] = [];
            for (const arg of node.args) {
              const child = evaluateFormula(arg);
              if (child.error !== undefined) return child;
              if (child.value === null) return { kind: "text", value: null };
              values.push(child.value as string);
            }
            return { kind: "text", value: values.join("") };
          }
          default:
            return evaluateArithmetic(node, descriptor);
        }
      }
    }
  }

  /** The `if`'s stand: the condition first, then only the selected branch.
   * The NULL's condition stands the else, the errored condition stands
   * neither. */
  function evaluateIf(node: Extract<Expr, { kind: "call" }>): NodeResult {
    const condition = evaluateFormula(node.args[0]!);
    if (condition.error !== undefined) return condition;
    const branchIndex = condition.value === null ? 2 : condition.value === true ? 1 : 2;
    return evaluateFormula(node.args[branchIndex]!);
  }

  /** The `coalesce`'s stand: the first non-NULL or the first error, the
   * empty string stands a value, the all-NULL's list stands the NULL. */
  function evaluateCoalesce(node: Extract<Expr, { kind: "call" }>): NodeResult {
    for (const arg of node.args) {
      const child = evaluateFormula(arg);
      if (child.error !== undefined) return child;
      if (child.value !== null) return child;
    }
    return { kind: input.resultKind, value: null };
  }

  /** The eager's stand: the children left to right, the first error's,
   * then the propagate's NULL over the function's own checks. */
  function evaluateArithmetic(node: Extract<Expr, { kind: "call" }>, descriptor: { id: string }): NodeResult {
    const children = node.args.map((arg) => evaluateFormula(arg));
    for (const child of children) {
      if (child.error !== undefined) return child;
    }
    if (children.some((child) => child.value === null)) {
      return { kind: resultKind(descriptor.id, children), value: null };
    }
    const values = children.map((child) => String(child.value));
    switch (descriptor.id) {
      case "add":
      case "sub":
      case "mul": {
        const [a, b] = [children[0]!, children[1]!];
        if (a.kind === "integer" && b.kind === "integer") {
          const outcome = integerArithmetic(descriptor.id, BigInt(values[0]!), BigInt(values[1]!));
          return outcome.ok
            ? { kind: "integer", value: outcome.value }
            : { kind: "integer", value: null, error: { code: "numeric_overflow" } };
        }
        const outcome = decimalArithmetic(descriptor.id, parseDecimal(values[0]!)!, parseDecimal(values[1]!)!);
        return outcome.ok
          ? { kind: "numeric", value: outcome.value }
          : { kind: "numeric", value: null, error: { code: "numeric_overflow" } };
      }
      case "div": {
        if (values[1] === "0") {
          return { kind: "numeric", value: null, error: { code: "division_by_zero" } };
        }
        const outcome = decimalDivision(parseDecimal(values[0]!)!, parseDecimal(values[1]!)!);
        return outcome.ok
          ? { kind: "numeric", value: outcome.value }
          : { kind: "numeric", value: null, error: { code: "numeric_overflow" } };
      }
      case "round": {
        const scale = values[1]!;
        if (!isRoundScaleInBounds(scale)) {
          return { kind: "numeric", value: null, error: { code: "round_scale_out_of_range" } };
        }
        const outcome = decimalRound(parseDecimal(values[0]!)!, Number(scale));
        return outcome.ok
          ? { kind: "numeric", value: outcome.value }
          : { kind: "numeric", value: null, error: { code: "numeric_overflow" } };
      }
      case "eq":
      case "ne":
      case "lt":
      case "lte":
      case "gt":
      case "gte": {
        const [a, b] = [children[0]!, children[1]!];
        const comparison =
          a.kind === b.kind ? compareKinds(a.kind, values[0]!, values[1]!) : compareScalars(values[0]!, values[1]!);
        const ordered = comparison < 0;
        const equal = comparison === 0;
        const matched =
          descriptor.id === "eq"
            ? equal
            : descriptor.id === "ne"
              ? !equal
              : descriptor.id === "lt"
                ? ordered
                : descriptor.id === "lte"
                  ? ordered || equal
                  : descriptor.id === "gt"
                    ? !ordered
                    : !ordered || equal;
        return { kind: "boolean", value: matched };
      }
      default:
        return { kind: "text", value: null, error: { code: "unsupported_registry_version" } };
    }
  }

  /** The node's static result's kind over the children's kinds (the
   * comparisons' boolean, the mixed integer/numeric's numeric). */
  function resultKind(id: string, children: readonly NodeResult[]): FormulaScalarType {
    if (id === "div" || id === "round") return "numeric";
    if (id === "eq" || id === "ne" || id === "lt" || id === "lte" || id === "gt" || id === "gte") return "boolean";
    const kinds = children.map((child) => child.kind);
    return kinds.every((kind) => kind === "integer") ? "integer" : "numeric";
  }

  const root = evaluateFormula(expr);
  if (root.error !== undefined) return { value: null, error: root.error };
  if (input.resultKind === "timestamptz" && typeof root.value === "string") {
    const canonical = normalizeTimestamptz(root.value);
    if (canonical === undefined) return { value: null, error: { code: "invalid_scalar" } };
    return { value: canonical };
  }
  return { value: root.value };
}

export { evaluateFormulaExpr };
export type { EvaluateFormulaInput };
