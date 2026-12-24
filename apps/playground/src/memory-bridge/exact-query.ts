import type { BridgeColumn, Column } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";
import { compareScalars } from "docblocks-react-ui/formula";

import { exactNumberText, validateExactNumber } from "./exact-number";

function columnAsBridge(column: Column): BridgeColumn {
  return {
    id: column.id,
    name: column.name,
    type: column.type,
    ...(column.operators !== undefined ? { operators: [...column.operators] } : {}),
    ...(column.reference !== undefined
      ? {
          refKind: column.reference.kind,
          refTableId: column.reference.tableId,
          refMany: column.reference.many,
          ...(column.reference.displayColumnId !== undefined
            ? { refDisplayColumn: column.reference.displayColumnId }
            : {}),
        }
      : {}),
    ...(column.formula !== undefined ? { computed: true as const } : {}),
  };
}

function exactType(column: Column | undefined): "integer" | "numeric" | undefined {
  return column && !column.reference && !column.system && (column.type === "integer" || column.type === "numeric")
    ? column.type
    : undefined;
}

function validateExactOperand(type: "integer" | "numeric", op: string, value: unknown): void {
  if (op === "between" || op === "in" || op === "not in") {
    if (!Array.isArray(value) || (op === "between" && value.length !== 2))
      throw new BridgeError("invalid_filter", "The filter operand must be a list of the expected length.");
    for (const item of value) validateExactNumber(type, item, "invalid_filter");
  } else if (value !== null || (op !== "is" && op !== "is not")) {
    validateExactNumber(type, value, "invalid_filter");
  }
}

function exactConditionMatches(type: "integer" | "numeric", op: string, value: unknown, expected: unknown): boolean {
  if (op === "empty" || op === "not empty") return op === "empty" ? value == null : value != null;
  if (op === "formula_error") return false;
  if (expected === null && (op === "is" || op === "is not")) return op === "is" ? value == null : value != null;
  if (value == null) return op === "is not" || op === "not in";
  if (expected == null) return false;
  const text = exactNumberText(type, value);
  const compare = (other: unknown) => compareScalars(text, other as string);
  switch (op) {
    case "is":
      return compare(expected) === 0;
    case "is not":
      return compare(expected) !== 0;
    case "<":
      return compare(expected) < 0;
    case "<=":
      return compare(expected) <= 0;
    case ">":
      return compare(expected) > 0;
    case ">=":
      return compare(expected) >= 0;
    case "between":
      return Array.isArray(expected) && compare(expected[0]) >= 0 && compare(expected[1]) <= 0;
    case "in":
      return Array.isArray(expected) && expected.some((item) => compare(item) === 0);
    case "not in":
      return Array.isArray(expected) && expected.every((item) => compare(item) !== 0);
    default:
      return false;
  }
}

export { columnAsBridge, exactConditionMatches, exactType, validateExactOperand };
