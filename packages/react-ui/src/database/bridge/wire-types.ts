/**
 * The wire's data model's types (the opaque ids, the table / column's
 * schema entries, the query's inputs — the filter / the sort / the page,
 * the ordered row's wire + the page / table's snapshots).
 */
import type { DatabaseRating, DatabaseSummary } from "docblocks-core";

import type { FormulaCellError, FormulaDefinition } from "./extensions/formulas";

/** An opaque stable identifier (the table / row / field / operation id). */
type Id = string;
/** The consumer's revision stand (the row / column / table's version). */
type Revision = string;
/** The ISO-8601 instant (the mutation's issue time). */
type IsoInstant = string;
/** A row's cells: the field id → the stored value. `null` clears a
 *  nullable cell; an absent key stands "do not change"; `undefined` is
 *  never a stored value (it is dropped before the JSON serialization). */
type CellMap = Record<Id, unknown>;

/** The table's catalog entry (the picker / the block's reference). */
interface TableRef {
  id: Id;
  name: string;
  revision: Revision;
  /** The hidden system table (the enum's options' catalog): absent from
   *  `listTables`, reachable by id. */
  system?: boolean;
}

/** The system column's role: its value comes from the row's own system
 *  fields, never from the cells — the grid renders it read-only. */
type ColumnSystem = "id" | "created" | "updated";

/** The column's schema entry (the consumer's field registry row). */
interface Column {
  id: Id;
  name: string;
  type: string;
  /** The position in the schema order (the 0-based seat). */
  position: number;
  nullable: boolean;
  revision: Revision;
  /** The operator catalog override; the consumer's default catalog for
   *  the type stands when absent. */
  operators?: string[];
  /** The reference relation over the plain column: the cell holds the
   *  referenced row's stable id (an option row id for the enum, a linked
   *  row id for the row link); `many` = the cell holds the array. The
   *  consumer creates the relation's own structures: the enum's hidden
   *  dictionary (the create's `enumOptions`) and, for a junction-based
   *  consumer, the `many` junction — the ids come back here. */
  reference?: {
    kind: "enum" | "row";
    /** The enum: the hidden dictionary table; the row link: the linked
     *  table. */
    tableId: Id;
    many: boolean;
    /** The display column of the referenced table (the enum option's
     *  label / the linked row's display; the default is the consumer's
     *  first text column / the pk). */
    displayColumnId?: Id;
    /** The enum's chip color column (a text column of the dictionary
     *  holding a hex; absent = the neutral chip). */
    colorColumnId?: Id;
    /** The `many` junction table (the consumer-owned link table behind
     *  the array cell; absent = the consumer keeps no junction). */
    junctionTableId?: Id;
  };
  /** The system role (the consumer's id / created / updated column): the
   *  cell value is the row's `id` / `createdAt` / `updatedAt`, never a
   *  stored cell — the package renders the column read-only (the
   *  selection and the copy stand, every write stands off). Absent = a
   *  plain data column. */
  system?: ColumnSystem;
  /** Computed fields are never writable through ordinary row or column mutations. */
  formula?: FormulaDefinition;
  /** Rating cells hold integers from one to the configured maximum (default five). */
  rating?: DatabaseRating;
  /** The number column's display attributes. */
  numberDisplay?: {
    decimals?: number;
    thousands?: boolean;
    prefix?: string;
    suffix?: string;
    allowNegative?: boolean;
  };
}

/** The table's schema + the table reference. */
interface TableDescription {
  table: TableRef;
  columns: Column[];
  schemaRevision: Revision;
}

/** A query operator descriptor (the value's kind the filter builder
 *  renders). */
interface QueryOperator {
  id: string;
  valueKind: "none" | "scalar" | "list";
}

/** The server's query semantics (the canonicalization stand the filter /
 *  sort values normalize to). */
interface QuerySemantics {
  semanticsVersion: string;
  collation: string;
  timezone: string;
  nullOrdering: "first" | "last";
  operatorsByColumnType: Record<string, QueryOperator[]>;
}

/** One filter condition (the column + the operator + the value; the value
 *  is absent only for the valueless operators). */
interface FilterConditionInput {
  columnId: Id;
  op: string;
  value?: unknown;
}

/** The recursive and/or filter input (the block's `filter` view state; the
 *  server canonicalizes and validates it against the declared operators —
 *  the unknown column / operator / type rejects). */
interface FilterInput {
  logic: "and" | "or";
  conditions: FilterConditionInput[];
  groups?: FilterInput[] | null;
}

/** The enum catalog's initial option (the column create's stand). */
interface EnumOptionInput {
  name: string;
  color?: string;
}

/** The create's reference: an enum column may omit the catalog's ids —
 *  the consumer creates the dictionary (and the `many` junction) from the
 *  create's `enumOptions` and returns them in the created column's
 *  `reference`. */
type ColumnReference = NonNullable<Column["reference"]>;
type ColumnCreateReference = Omit<ColumnReference, "tableId"> & { tableId?: Id };

/** The column create's input: the wire column (the ids are bridge-owned) +
 *  the enum's initial options. */
interface ColumnCreateInput {
  column: Omit<Column, "id" | "revision" | "reference" | "formula"> & {
    reference?: ColumnCreateReference;
  };
  afterColumnId?: Id;
  /** The enum column's initial catalog: the consumer creates the hidden
   *  dictionary (and the `many` junction where it keeps one), assigns the
   *  ids, and returns them in the created column's `reference`. */
  enumOptions?: EnumOptionInput[];
}

/** The sort input: the ordered sort keys (the null ordering per key). */
type SortInput = { fieldId: Id; direction: "asc" | "desc"; nulls?: "first" | "last" }[];

/** The page query: the filter + the sort + the optional chunk size. The
 *  client sends no `limit` — the returned chunk is the consumer's default
 *  (its `limits.maxPageSize` stands the ceiling); the cursor continues the
 *  query the snapshot was taken with. */
interface PageQuery {
  /** Requires columnSummariesV1. Evaluated after filtering and before pagination. */
  summaries?: DatabaseSummary[];
  filter?: FilterInput;
  sort?: SortInput;
  /** The requested chunk size (optional): absent = the consumer's default
   *  page. */
  limit?: number;
}

/** A wire row: the stable id + the canonical physical order key (a finite
 *  IEEE-754 number — never a string, NaN or infinity; the canonical total
 *  order is `(orderKey, rowId)`) + the revision + the cells + the row's
 *  system instants (the `created` / `updated` system columns' values;
 *  absent = the column is empty). The page's row order is the array's
 *  order. */
interface RowWire {
  id: Id;
  orderKey: number;
  revision: Revision;
  cells: Record<string, unknown>;
  /** An errored result has a null cell and an entry here; ordinary nulls have no entry. */
  cellErrors?: Partial<Record<Id, FormulaCellError>>;
  /** The row's creation instant (the `created` system column's value). */
  createdAt?: IsoInstant;
  /** The row's last-write instant (the `updated` system column's value). */
  updatedAt?: IsoInstant;
}

/** An ordered row page: the rows in the server's order + the opaque next
 *  cursor (null = the last page) + the snapshot's top event boundary +
 *  the schema revision + the query fingerprint (the server's signed
 *  canonical form — the client never constructs one). */
interface RowPage {
  rows: RowWire[];
  nextCursor: string | null;
  asOfSeq: number;
  schemaRevision: Revision;
  queryFingerprint: string;
}

/** The page + the query semantics. */
type PageSnapshot = RowPage & { semantics: QuerySemantics };

/** The initial load: the schema and the first page from one consistent
 *  snapshot (the `page.asOfSeq` is the R both represent). */
type TableSnapshot = TableDescription & {
  page: PageSnapshot;
  summaries?: (DatabaseSummary & { value: number | string | null })[];
};

export type {
  CellMap,
  Column,
  ColumnCreateInput,
  ColumnCreateReference,
  ColumnSystem,
  EnumOptionInput,
  FilterConditionInput,
  FilterInput,
  Id,
  IsoInstant,
  PageQuery,
  PageSnapshot,
  QueryOperator,
  QuerySemantics,
  Revision,
  RowPage,
  RowWire,
  SortInput,
  TableDescription,
  TableRef,
  TableSnapshot,
};
