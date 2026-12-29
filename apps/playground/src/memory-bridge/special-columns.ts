import { BridgeError, conditionMatches } from "docblocks-react-ui";
import type { Column, FilterConditionInput } from "docblocks-react-ui";

import { DATABASE_RATING_STYLES, DEFAULT_DATABASE_RATING, MAX_DATABASE_RATING, isHexColor } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import type { MemoryTable } from "./models";

const NUMERIC_LIST_OPERATORS = new Set(["between", "in", "not in"]);

type ColumnKind = Pick<Column, "type" | "reference">;
type SpecialColumnSpec = ColumnKind & Pick<Column, "rating">;

function specialColumnType(column: ColumnKind | undefined) {
  if (!column || column.reference !== undefined) return undefined;
  switch (column.type) {
    case "rating":
    case "user":
    case "url":
    case "email":
    case "phone":
      return column.type;
    default:
      return undefined;
  }
}

function isRatingSettingsValid(column: ColumnKind & { rating?: unknown }): column is SpecialColumnSpec {
  const setting = column.rating;
  if (setting === undefined) return true;
  if (
    specialColumnType(column) !== "rating" ||
    setting === null ||
    typeof setting !== "object" ||
    Array.isArray(setting)
  ) {
    return false;
  }
  const { style, color, max } = setting as Partial<DatabaseRating>;
  return (
    DATABASE_RATING_STYLES.some((candidate) => candidate === style) &&
    typeof color === "string" &&
    color.length === 7 &&
    isHexColor(color) &&
    isRatingInteger(max, MAX_DATABASE_RATING)
  );
}

function isRatingInteger(value: unknown, max: number): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

function ratingMaximum(column: SpecialColumnSpec): number {
  return column.rating?.max ?? DEFAULT_DATABASE_RATING.max;
}

function isUserId(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isSpecialCellValid(column: SpecialColumnSpec, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  switch (specialColumnType(column)) {
    case "rating":
      return isRatingInteger(value, ratingMaximum(column));
    case "user":
      return isUserId(value);
    case "url":
    case "email":
    case "phone":
      return typeof value === "string";
    default:
      return true;
  }
}

function validateSpecialColumnTransition(table: MemoryTable, column: Column, next: SpecialColumnSpec): void {
  const nextType = specialColumnType(next);
  if (nextType === undefined) return;
  if (
    nextType === specialColumnType(column) &&
    (nextType !== "rating" || ratingMaximum(next) >= ratingMaximum(column))
  ) {
    return;
  }
  // Retained deleted rows can be restored under the new definition.
  if (table.rows.some((row) => !isSpecialCellValid(next, row.cells[column.id]))) {
    throw new BridgeError("validation", `The new settings for column "${column.name}" do not admit its stored values.`);
  }
}

function usesNumericList(column: ColumnKind, op: string, exactNumeric: boolean): boolean {
  return (exactNumeric || specialColumnType(column) === "rating") && NUMERIC_LIST_OPERATORS.has(op);
}

function validateSpecialOperand(column: ColumnKind, { op, value }: FilterConditionInput): void {
  const type = specialColumnType(column);
  const equality = op === "is" || op === "is not";
  if (value === null && equality) return;
  if (type === "user" && equality && !isUserId(value)) {
    throw new BridgeError("invalid_filter", "The user filter operand must be a nonblank ID.");
  }
  if (type !== "rating") return;
  const valid = NUMERIC_LIST_OPERATORS.has(op)
    ? Array.isArray(value) && (op !== "between" || value.length === 2) && value.every(Number.isFinite)
    : Number.isFinite(value);
  if (!valid) throw new BridgeError("invalid_filter", "The rating filter requires numeric operands.");
}

function specialConditionMatches(
  column: ColumnKind | undefined,
  { op, value }: FilterConditionInput,
  cell: unknown
): boolean {
  const type = specialColumnType(column);
  if (type === "user" && (op === "is" || op === "is not")) {
    const equal = (cell ?? null) === (value ?? null);
    return op === "is" ? equal : !equal;
  }
  // A missing rating must not coerce to zero in an ordering comparison.
  if (
    type === "rating" &&
    cell == null &&
    (op === "<" || op === "<=" || op === ">" || op === ">=" || op === "between")
  ) {
    return false;
  }
  return conditionMatches(op, cell, value);
}

export {
  isRatingSettingsValid,
  isSpecialCellValid,
  specialColumnType,
  specialConditionMatches,
  usesNumericList,
  validateSpecialColumnTransition,
  validateSpecialOperand,
};
