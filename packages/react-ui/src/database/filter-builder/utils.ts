/**
 * The filter payload's pure helpers: the empty ("no filter") shape, the
 * recursion depth cap, and whether a payload is applicable (every condition
 * that takes a value has one).
 */
import type { DatabaseFilterPayload } from "docblocks-core";

import { isCanonicalInteger, isCanonicalNumeric } from "../../formula";
import { VALUELESS_OPERATORS, columnAnnotation } from "../bridge";
import type { BridgeColumn, QueryOperator } from "../bridge";

/** The filter recursion depth cap (the package's UI constant; a backend
 *  validates the depth on its own). */
const FILTER_MAX_DEPTH = 4;

/** The empty filter payload (the "no filter" shape the Clear writes). */
function emptyFilter(): DatabaseFilterPayload {
  return { logic: "and", conditions: [] };
}

type ExactFilterOperandKind = Exclude<QueryOperator["valueKind"], "none">;

function exactFilterValueKind(column: BridgeColumn, operator: string): QueryOperator["valueKind"] {
  const declared = column.exactOperators?.find(({ id }) => id === operator);
  if (declared !== undefined) return declared.valueKind;
  if (VALUELESS_OPERATORS.has(operator)) return "none";
  return operator === "between" || operator === "in" || operator === "not in" ? "list" : "scalar";
}

function isExactFilterOperand(
  value: unknown,
  kind: NonNullable<BridgeColumn["exactNumber"]>,
  operator: string,
  valueKind: ExactFilterOperandKind
): value is string | string[] {
  const canonical = kind === "integer" ? isCanonicalInteger : isCanonicalNumeric;
  const isExactScalar = (entry: unknown): entry is string => typeof entry === "string" && canonical(entry);
  if (valueKind === "scalar") return isExactScalar(value);
  if (!Array.isArray(value) || value.length === 0 || (operator === "between" && value.length !== 2)) return false;
  for (const entry of value) {
    if (!isExactScalar(entry)) return false;
  }
  return true;
}

/** Whether every condition has an applicable operand, if required. */
function filterIsComplete(payload: DatabaseFilterPayload | null, columns: BridgeColumn[]): boolean {
  if (payload === null) return true;
  for (const condition of payload.conditions) {
    const column = columns.find((entry) => entry.id === condition.columnId);
    if (column === undefined) return false;
    const annotation = columnAnnotation(column);
    const value = condition.value;
    if (column.exactNumber !== undefined) {
      if (!annotation.operators.includes(condition.op)) return false;
      const valueKind = exactFilterValueKind(column, condition.op);
      if (valueKind === "none") {
        if (column.exactOperators !== undefined && value !== undefined) return false;
      } else if (!isExactFilterOperand(value, column.exactNumber, condition.op, valueKind)) {
        return false;
      }
      continue;
    }
    if (annotation.valueless.has(condition.op)) continue;
    if (value === undefined || value === null || value === "") return false;
    if (Array.isArray(value) && value.length === 0) return false;
  }
  for (const group of payload.groups ?? []) {
    if (!filterIsComplete(group, columns)) return false;
  }
  return true;
}

export { FILTER_MAX_DEPTH, emptyFilter, exactFilterValueKind, filterIsComplete, isExactFilterOperand };
export type { ExactFilterOperandKind };
