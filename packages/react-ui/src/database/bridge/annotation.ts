/**
 * The column annotation: the operator catalog + the value input kind derived
 * from the column's Postgres type, explicit overrides, or reference kind.
 * Exact-number metadata supplies the catalog and valueless operators for
 * exact filters; the column's `operators` still restrict the available IDs.
 * The filter builder renders from this annotation.
 */
import type { BridgeColumn, BridgeColumnAnnotation, BridgeValueInput } from "./models";

/** The operators that take no value (the emptiness checks + the
 *  computed column's error check). */
const VALUELESS_OPERATORS = new Set(["empty", "not empty", "formula_error"]);

/** The string operators (the text-like columns). */
const TEXT_OPERATORS = ["is", "is not", "contains", "not contains", "starts with", "ends with", "empty", "not empty"];
/** The comparison operators (the numeric columns). */
const NUMBER_OPERATORS = ["is", "is not", "<", "<=", ">", ">=", "between", "empty", "not empty"];
/** The date / datetime operators. */
const DATE_OPERATORS = ["is", "before", "after", "between", "empty", "not empty"];
/** The time-of-day operators. */
const TIME_OPERATORS = ["is", "is not", "before", "after", "between", "empty", "not empty"];
/** The boolean operators: a boolean cell is never null (a non-nullable
 *  column), so the emptiness's checks stand nowhere in its catalog. */
const BOOLEAN_OPERATORS = ["is", "is not"];
/** The equality-only operators (the interval / unknown). */
const EQUALITY_OPERATORS = ["is", "is not"];

/** The standard PostgreSQL type names per operator / input group. The contract
 *  is type-agnostic — this is the package's DEFAULT catalog; a non-standard
 *  type name falls back to the minimal `is` / `is not` + the text input, and
 *  the consumer's `operators` override always wins. */
const TEXT_TYPES = new Set([
  "text",
  "url",
  "email",
  "phone",
  "varchar",
  "character varying",
  "char",
  "character",
  "citext",
  "name",
  "xml",
  "tsvector",
  "tsquery",
  "bytea",
  "inet",
  "cidr",
  "macaddr",
  "macaddr8",
  "point",
  "line",
  "lseg",
  "box",
  "path",
  "polygon",
  "circle",
]);
const NUMBER_TYPES = new Set([
  "number",
  "rating",
  "smallint",
  "integer",
  "int",
  "bigint",
  "real",
  "double precision",
  "numeric",
  "decimal",
  "money",
]);
const BOOLEAN_TYPES = new Set(["boolean", "bool"]);
const DATE_TYPES = new Set(["date"]);
const DATETIME_TYPES = new Set(["timestamp", "timestamptz", "timestamp with time zone", "timestamp without time zone"]);
const TIME_TYPES = new Set(["time", "timetz", "time with time zone", "time without time zone"]);
const INTERVAL_TYPES = new Set(["interval"]);

/** The base type of a (possibly array) type name: `integer[]` → `integer`. */
function baseType(type: string): string {
  return type.replace(/\[\]$/, "").trim();
}

/** The package's default operator catalog for a type name (undefined = the minimal fallback). */
function operatorCatalog(type: string): string[] | undefined {
  const base = baseType(type);
  if (base === "user") return ["is", "is not", "empty", "not empty"];
  if (TEXT_TYPES.has(base)) return TEXT_OPERATORS;
  if (NUMBER_TYPES.has(base)) return NUMBER_OPERATORS;
  if (BOOLEAN_TYPES.has(base)) return BOOLEAN_OPERATORS;
  if (INTERVAL_TYPES.has(base)) return EQUALITY_OPERATORS;
  if (DATE_TYPES.has(base) || DATETIME_TYPES.has(base)) return DATE_OPERATORS;
  if (TIME_TYPES.has(base)) return TIME_OPERATORS;
  return undefined;
}

/** The package's default value input kind for a type name (undefined = the text fallback). */
function valueInputFor(type: string): BridgeValueInput | undefined {
  const base = baseType(type);
  if (TEXT_TYPES.has(base)) return "text";
  if (NUMBER_TYPES.has(base)) return "number";
  if (BOOLEAN_TYPES.has(base)) return "boolean";
  if (DATE_TYPES.has(base)) return "date";
  if (DATETIME_TYPES.has(base)) return "datetime";
  if (TIME_TYPES.has(base) || INTERVAL_TYPES.has(base)) return "text";
  return undefined;
}

/**
 * Builds the operator catalog and value input kind for the column.
 * Classic columns and exact columns without metadata retain the type,
 * reference, and explicit operator defaults.
 */
function columnAnnotation(column: BridgeColumn): BridgeColumnAnnotation {
  const exactOperators = column.exactNumber === undefined ? undefined : column.exactOperators;
  let operators: string[];
  if (exactOperators !== undefined) {
    const declaredIds = exactOperators.map(({ id }) => id);
    operators = column.operators?.filter((id) => declaredIds.includes(id)) ?? declaredIds;
  } else if (column.operators !== undefined) {
    operators = [...column.operators];
  } else if (column.refKind === "enum" || column.refKind === "row") {
    // The emptiness's checks stand the single / the many alike (the null's
    // cell / the absent's link).
    operators = ["is", "is not", "empty", "not empty"];
  } else if (column.computed !== undefined) {
    // The computed column's catalog: the result type's operators + the
    // valueless `formula_error` (the errored cell's match; `empty` never
    // matches an error).
    const base = operatorCatalog(column.type) ?? ["is", "is not"];
    operators = base.includes("formula_error") ? [...base] : [...base, "formula_error"];
  } else {
    operators = operatorCatalog(column.type) ?? ["is", "is not"];
  }
  let valueInput: BridgeValueInput;
  if (column.refKind === "enum") valueInput = "enum";
  else if (column.refKind === "row") valueInput = "row-link";
  else valueInput = valueInputFor(column.type) ?? "text";
  const valueless = new Set(
    exactOperators === undefined
      ? operators.filter((id) => VALUELESS_OPERATORS.has(id))
      : exactOperators.filter(({ id, valueKind }) => valueKind === "none" && operators.includes(id)).map(({ id }) => id)
  );
  return { operators, valueInput, valueless };
}

export { TEXT_TYPES, VALUELESS_OPERATORS, columnAnnotation };
