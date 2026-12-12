/**
 * The agreed `registry-1` descriptors: the 15 function ids, the inclusive arities, the argument sets with their
 * compatibility links, the result's inference, the NULL's behavior and the
 * intrinsic cell's errors. A null maximum stands the variadic signature
 * (still bounded by the AST's limits). The argument's indices are
 * zero-based; `compatibleWith` points at the argument whose type this one
 * must link with.
 */
import type { FormulaRegistry } from "../database/bridge/extensions/formulas";

const FORMULA_REGISTRY_1: FormulaRegistry = {
  version: "registry-1",
  functions: [
    {
      id: "add",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["integer", "numeric"] },
        { types: ["integer", "numeric"], compatibleWith: 0 },
      ],
      result: { kind: "common", arguments: "all" },
      nullBehavior: { kind: "propagate" },
      errors: [{ code: "numeric_overflow" }],
    },
    {
      id: "sub",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["integer", "numeric"] },
        { types: ["integer", "numeric"], compatibleWith: 0 },
      ],
      result: { kind: "common", arguments: "all" },
      nullBehavior: { kind: "propagate" },
      errors: [{ code: "numeric_overflow" }],
    },
    {
      id: "mul",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["integer", "numeric"] },
        { types: ["integer", "numeric"], compatibleWith: 0 },
      ],
      result: { kind: "common", arguments: "all" },
      nullBehavior: { kind: "propagate" },
      errors: [{ code: "numeric_overflow" }],
    },
    {
      id: "div",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["integer", "numeric"] },
        { types: ["integer", "numeric"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "numeric" },
      nullBehavior: { kind: "propagate" },
      errors: [{ code: "division_by_zero" }, { code: "numeric_overflow" }],
    },
    {
      id: "round",
      arity: { min: 2, max: 2 },
      arguments: [{ types: ["integer", "numeric"] }, { types: ["integer"] }],
      result: { kind: "fixed", type: "numeric" },
      nullBehavior: { kind: "propagate" },
      errors: [{ code: "round_scale_out_of_range" }, { code: "numeric_overflow" }],
    },
    {
      id: "eq",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "ne",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "lt",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "lte",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "gt",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "gte",
      arity: { min: 2, max: 2 },
      arguments: [
        { types: ["text", "integer", "numeric", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "date", "timestamptz"], compatibleWith: 0 },
      ],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "if",
      arity: { min: 3, max: 3 },
      arguments: [
        { types: ["boolean"] },
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"], compatibleWith: 1 },
      ],
      result: { kind: "common", arguments: [1, 2] },
      nullBehavior: { kind: "branch", nullCondition: "else" },
      errors: [],
    },
    {
      id: "concat",
      arity: { min: 2, max: null },
      arguments: [{ types: ["text"] }, { types: ["text"] }],
      restArgument: { types: ["text"] },
      result: { kind: "fixed", type: "text" },
      nullBehavior: { kind: "propagate" },
      errors: [],
    },
    {
      id: "is_empty",
      arity: { min: 1, max: 1 },
      arguments: [{ types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"] }],
      result: { kind: "fixed", type: "boolean" },
      nullBehavior: { kind: "testEmpty" },
      errors: [],
    },
    {
      id: "coalesce",
      arity: { min: 2, max: null },
      arguments: [
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"] },
        { types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"], compatibleWith: 0 },
      ],
      restArgument: {
        types: ["text", "integer", "numeric", "boolean", "date", "timestamptz"],
        compatibleWith: 0,
      },
      result: { kind: "common", arguments: "all" },
      nullBehavior: { kind: "firstNonNull" },
      errors: [],
    },
  ],
  limits: { maxDepth: 32, maxNodes: 256, maxLiteralBytes: 4_096 },
};

export { FORMULA_REGISTRY_1 };
