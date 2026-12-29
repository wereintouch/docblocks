/**
 * The grid-facing's contract's shapes (the bridge column / table
 * description's view over the wire's schema — the display attributes
 * flattened, the cell annotation + the value's parse contract).
 */
import type { DatabaseRating } from "docblocks-core";

import type { Expr } from "./extensions/formulas";
import type { ColumnSystem, QueryOperator } from "./wire-types";

/**
 * A bridge column (the grid's view over the wire's `Column` — the display
 * attributes flattened, the reference relation's fields in the wire's
 * `reference` stand). The `type` is a standard PostgreSQL type name (or
 * the consumer's own name): the contract is type-agnostic — the package
 * does not validate the set; the consumer maps type → DDL and type →
 * cell editor. `operators` is the consumer's operator catalog override;
 * when absent, the package's default catalog for the type stands (the
 * filter builders), and the query must apply exactly the declared
 * operators. The `decimals` / `thousands` / `prefix` / `suffix` /
 * `allowNegative` fields are the number column's display attributes (the
 * column's own data — the package's number formatter reads them). The
 * reference fields declare a RELATION over the plain column:
 * `refKind "enum"` — the cell value is the option row id of the dict
 * table (`refTableId`); `refKind "row"` — the cell value is the linked
 * table's row id (`refDisplayColumn` declares which column of the linked
 * table stands the display; the default is the first text column / the
 * pk). `refMany` is the many cardinality (the cell value is an ARRAY of
 * the option row ids / the row ids; the consumer maps the array to a
 * junction table behind the row's write).
 */
interface BridgeColumn {
  id: string;
  name: string;
  type: string;
  rating?: DatabaseRating;
  /** Set only on projected integer and decimal columns. Values and filter operands use canonical strings. */
  exactNumber?: "integer" | "numeric";
  /** Operator IDs and operand shapes for exact-number filters, subject to the column's `operators` restriction. */
  exactOperators?: readonly QueryOperator[];
  operators?: string[];
  /** The reference table (the dict table for the enum options / the
   *  linked table for the row links). */
  refTableId?: string;
  /** The reference kind: "enum" (the dict table's rows are the options)
   *  or "row" (the cell holds the linked row's row id). */
  refKind?: "enum" | "row";
  /** The many cardinality (the cell value is an array). */
  refMany?: boolean;
  /** The display column of the referenced table (the enum option's label /
   *  the row-link display; the default is the consumer's first text column
   *  / the pk). */
  refDisplayColumn?: string;
  /** The enum's chip color column (the consumer's, a hex text column;
   *  absent = the neutral chip). */
  refColorColumn?: string;
  /** The `many` junction table (the consumer-owned link table behind the
   *  array cell; absent = the consumer keeps no junction). */
  refJunctionTable?: string;
  /** The number's digit count after the point (default 0 = integer). */
  decimals?: number;
  /** The thousands' separator (the space grouping: `1 000 000`). */
  thousands?: boolean;
  /** The display's prefix stand (e.g. the currency sign). */
  prefix?: string;
  /** The display's suffix stand. */
  suffix?: string;
  /** Whether negative values are allowed (the edit rejects them otherwise). */
  allowNegative?: boolean;
  /** The system role (the consumer's id / created / updated column): the
   *  value comes from the row's own system fields (the id / the created
   *  / the updated instant), never from a cell, and the grid renders the
   *  column read-only. Absent = a plain data column. */
  system?: ColumnSystem;
  /** The computed column (the `formulaV1` extension): the cell is the
   *  server's evaluated expression (read-only over every input; the
   *  `formula_error` operator matches its errored cells). */
  computed?: true;
  /** The computed column's definition (the expression's AST over the
   *  field's references; the editor's replace's seed stands it). */
  formula?: { expr: Expr; registryVersion: string };
}

/**
 * The table description (the grid's view over the wire's
 * `TableDescription`): the table's name + the grid's columns.
 */
interface BridgeTableDescription {
  name: string;
  columns: BridgeColumn[];
}

/** The cell value input kind the annotation derives from the column type. */
type BridgeValueInput = "text" | "number" | "boolean" | "date" | "datetime" | "enum" | "row-link" | "none";

/** The column annotation the filter builder renders from. */
interface BridgeColumnAnnotation {
  /** The operator catalog (the consumer's `operators` override or the package default for the type). */
  operators: string[];
  /** The value input kind (none = no value is taken: empty / not-empty). */
  valueInput: BridgeValueInput;
  /** Whether the operators take no value (empty / not-empty). */
  valueless: Set<string>;
}

/**
 * The parse result of a typed cell / filter value: the committed value
 * (`null` for the empty string) or the validation error (the input is not
 * committed — the editor keeps / reverts to the last valid value).
 */
type CellValueParse = { ok: true; value: unknown } | { ok: false; error: string };

export type { BridgeColumn, BridgeColumnAnnotation, BridgeTableDescription, BridgeValueInput, CellValueParse };
