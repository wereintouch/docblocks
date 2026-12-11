# Database bridge

This document specifies the `DatabaseBridge` contract (protocol v2) — the
interface between `docblocks-react-ui`'s database block and a consumer's own
database. Rows are consumer-owned data: the library ships the contract, the
grid UI, and the controller only; the database, the server, and the live
transport are the consumer's responsibility. The type source is
`packages/react-ui/src/database/bridge/` (`models.ts`, `errors.ts`,
`protocol.ts`), and `apps/playground/src/memory-bridge/` holds a full
in-repo reference implementation used by the playground harness.

## 1. Model

- **Rows are DATA, not blocks.** The document stores only a `tableId`
  reference (the external form) plus the block's view state (`filter`,
  `sort`, display attributes). The schema, the rows, the event log, and
  authorization live in the consumer's database. The inline form (columns +
  rows stored in the document) is a standalone mode with no bridge.
- **Stable opaque ids**: `tableId` / `rowId` / `fieldId` (column) are stable
  opaque identifiers; the label (name) is NOT the identity — renaming never
  changes the id. **Names are NOT unique**: a consumer must not derive an id
  from a name and must not require name uniqueness — two tables (or columns)
  sharing a name are legal; only the id distinguishes them. A consumer MAY
  enforce its own name-uniqueness policy as its own rule and reject a create
  with a `validation` error carrying its own localized `message` (there is no
  `name-taken` code in the closed vocabulary).
- **Row order is an ordered array, not an id-keyed record.** A page is a
  `RowWire[]` (the wire form of a row: `id` + `orderKey` — the canonical
  physical order, a finite IEEE-754 number; the canonical total order is
  `(orderKey, rowId)` — + `revision` + `cells`). The array's order is the
  server's order; client-side re-sorting is forbidden.
- **Untrusted input**: every `tableId` / `rowId` / `fieldId`, filter, sort,
  cursor, cell value, and the document reference itself is untrusted input;
  the server validates and normalizes each one and scopes every lookup to
  the verified session.
- **Cells are `CellMap`**: `fieldId → value`; `null` clears a nullable cell;
  an absent key means "leave unchanged"; `undefined` is never stored.

## 2. Protocol negotiation

- `describeProtocol(): Promise<ProtocolDescriptor>` runs BEFORE any other
  use: `protocolVersion: 2` (literal) plus `capabilities` — a set of 11
  capability names. **The baseline set (the capability gate — a mismatch on
  any of them is a `protocol_mismatch`; `BASELINE_CAPABILITIES`) is
  `orderedRows`, `snapshotReplay`, `idempotentWrites`, `structuredErrors`,
  `viewInvalidation`** (all required). The optional capabilities — `cas`,
  `rowRestore`, `columnRestore`, `serverSort`, `mixedBatch`,
  `materializedWindow` — gate only the UI paths that need them; their
  absence is not a mismatch.
- `limits` holds finite, enforced ceilings: `maxFilterDepth`,
  `maxFilterTerms`, `maxPageSize`, `maxBatchOps`, `maxRequestBytes`,
  `maxFrameBytes`, `maxSubscriptions` (the server enforces them with
  `limit_exceeded` / `payload_too_large`) — plus retention horizons
  (`operationRetentionSeconds`, `retryHorizonSeconds`).
- A version or baseline-capability mismatch is a `protocol_mismatch`, never
  a silent downgrade. `useTableList` negotiates before catalog reads and
  mutations. The grid enables its catalog and reference operations only
  after the current table has finished bootstrapping. Consumers using the
  headless `useDatabaseTable` hook call its mutation methods in the `ready`
  phase.

## 3. Reading

- **`snapshotTable(tableId, query): Promise<TableSnapshot>` is the ONLY
  initial load**: the schema plus the first page from ONE consistent
  snapshot (`TableDescription` + `PageSnapshot` — `RowPage` +
  `QuerySemantics`; `page.asOfSeq` is the `R` both represent). The query is
  a `PageQuery { filter?, sort?, limit? }` (filter — a recursive and/or
  `FilterInput`; sort — ordered keys with per-key null ordering; the client
  sorts only through the server, and the `serverSort` capability gates the
  UI control). **`limit` is an optional chunk size**: the client does not
  send it — the chunk is the consumer's default (capped by its own
  `limits.maxPageSize`); the cursor continues the same query as the
  snapshot. Each **`RowWire`** carries `createdAt?` / `updatedAt?` (ISO
  instants of the row — the values of the `created` / `updated` system
  columns; absent = an empty column).
- **`queryNextPage(tableId, input)`** runs only after `snapshotTable`, on an
  opaque query-bound cursor (`nextCursor: string | null`; `null` = the last
  page). The cursor is **signed by the server** in canonical form — the
  client never constructs one (`queryFingerprint` signs the canonical
  query). The reference implementation (the memory bridge in the playground
  harness) signs the cursor and fingerprint with HMAC-SHA256 under a
  per-instance key (32 bytes, CSPRNG by default; a fixed `cursorKey` is
  available for deterministic tests / a shared-secret mirror); the token
  format is `v3:<canonicalJson>.<signature>` (opaque — an implementation
  detail, not the contract). The signature is verified FIRST — a tampered
  payload, a foreign key, or an unsigned legacy token is rejected as
  `cursor_expired` before the expiry / fingerprint / boundary checks run.
- **`resolveRowDisplay(tableId, { rowIds, displayColumn? }):
Promise<Record<Id, string | null>>`** resolves row-link cells (rowId →
  display text); a **dead rowId resolves to `null`, not the empty string**
  (the lenient stand: the chip renders as orphaned). The display column is
  the declared one (`reference.displayColumnId`) or the first text column /
  primary key.
- `QuerySemantics` carries the server's query semantics (canonicalization:
  `semanticsVersion` / `collation` / `timezone` / `nullOrdering` /
  `operatorsByColumnType` — the per-type operator catalog).

## 4. Writing

- **Atomic mixed batch: `batchRows(tableId, { ops }, ctx)`** — ordered
  `ops[]` commit as ONE transaction (all or nothing; a failure reports the
  index and the code of the first un-executable operation, with no partial
  envelope). The op kinds: `create` (`beforeRowId` sets the position — the
  order-key allocation plus an in-transaction rebalance), `update`
  (`cells`), `delete`, `move` (`beforeRowId: Id | null`); per-op
  `expectedRevision?` (the CAS stand).
- **`MutationContext`** (every mutation): `operationId` (the client-issued
  idempotency key — a UUID, unique within the operation retention) +
  `issuedAt` (ISO-8601) + `expectedRevision?` (its absence selects the LWW
  default — the last committed write of the same cell wins).
- **Idempotency**: a repeated `operationId` with the same body returns the
  original committed result without re-applying the effect (replay); a
  different body is an `idempotency_conflict`; an id outside the retention
  is an `idempotency_expired` (never executed again).
- **`undeleteRows`** restores soft-deleted rows: one atomic operation,
  independent of the batch (capability `rowRestore`).
- **`MutationReceipt<T>`**: `operationId` + `txId` + `committedSeq` +
  `result: T` + `revisions: Record<Id, Revision>`; the outer commit
  envelope of the same operation carries the same receipt.
- **Lost responses**: `getOperationStatus(operationId)` returns the
  committed receipt or `pending` (lost-response reconciliation; an unknown
  id NEVER triggers a new mutation). This surface is for **consumers**:
  reconciliation is consumer-side (a BFF stack uses the surface for
  lost-response handling). The package's own UI surfaces — the grid /
  `useDatabaseTable` — never call the status branch: their convergence
  relies on the next snapshot or envelope. The UI reuses the attempt's
  `operationId` when retrying an unconfirmed table rename (undo or redo),
  or a redo that creates a row, a column, or a batch of pasted rows. A
  confirmed attempt ends that retry cycle: the next undo or redo is a new
  write. Other history operations do not guarantee idempotent replay.

## 5. Live feed (push channel)

- **`subscribeTable(tableId, { afterSeq }, observer) → SubscriptionHandle`**
  is the only push channel (the transport is the consumer's: WS / SSE /
  polling). Bootstrap: snapshot at `R` → subscribe(`afterSeq = R`) → replay
  (all `seq > R` in the table's order) → live.
- **Statuses**: `connecting` → `replaying` → `live` → `closed`.
- **Observer**:
  - `ready({ afterSeq, headSeq, protocol })` — the subscriber is
    registered (replay starts from `afterSeq`; `headSeq` is the table's
    current head);
  - `event(TableEvent)` — an ordered at-least-once stream;
  - `status(SubscriptionStatus)` — the phases;
  - `error(BridgeError)` — transport errors;
  - `reset({ code })` — a forced rebaseline: the local page is discarded
    and a fresh snapshot is taken (`replay_expired` / `permission_lost` /
    `gap_detected`).
- **Append-only per-table envelope stream**: one committed transaction →
  one outer envelope → one `seq` / `prevSeq` pair (`seq` is monotonic, not
  necessarily previous + 1; a loss is detected through the `prevSeq`
  CHAIN, not by arithmetic; `prevSeq: null` marks the first envelope).
- **Envelope kinds**: `commit` (ordered nested domain events + the origin
  `originSessionId` — the per-connection stand: a second tab of the same
  user is NOT the origin — + `operationId` + receipt) and `invalidate` (an
  explicit rebaseline — a server reset signal or a large rebalance;
  `originSessionId` is `null` for a server reset; `events` is `[]`).
- **Domain events** (nested; they never carry their own seq):
  `table.created` / `table.renamed` / `table.deleted`;
  `field.created` / `field.updated` / `field.restored` / `field.deleted`
  (deleted carries `before` — the soft-delete snapshot);
  `row.created` / `row.updated` / `row.restored` / `row.moved` (carry a
  `RowWire`), `row.deleted` (carries `before` + `deletedRevision`);
  `enum.option.renamed`.
- Client bootstrap (grid): snapshot → subscribe → replay → live; an
  `invalidate` triggers a page refetch over the LIVE subscription (no
  re-subscribe); a failed undo entry stays retryable.

## 6. Catalog and schema

- **Catalog**: `listTables` (visible tables — system tables are EXCLUDED;
  enum catalogs are reachable by id), `createTable({ name, system? }, ctx)`
  (created empty — the schema is built with `createColumn`; the name is a
  label, the id is assigned by the consumer; duplicate names are legal),
  `renameTable(tableId, { name }, ctx)` (the table's name is SHARED across
  every referencing block), and `describeTable(tableId)` (`TableDescription`:
  `table: TableRef` + `columns: Column[]` + `schemaRevision`).
- **Schema**: `createColumn` (after `afterColumnId` or at the end; for an
  enum column the consumer passes `enumOptions` and atomically creates the
  hidden catalog — plus the `many` junction table where it keeps one —
  returning their ids in the created column's `reference`; the client never
  creates or names catalog structures itself), `updateColumn` (rename is the
  `name` key — NOT a separate command), `deleteColumn` (soft-delete
  posture: the definition and the anchor position are PRESERVED — the
  `field.deleted` event carries `before`; values in rows are NOT erased),
  and `restoreDeletedColumn` (capability `columnRestore` — the schema, the
  position, and the values are restored).
- **Column (wire)**: `id` / `name` / `type` (a standard PostgreSQL name or
  a consumer-defined one — the contract is type-AGNOSTIC: the package does
  not validate the set; the consumer maps type → DDL and type → cell
  editor) + `position` (0-based seat) + `nullable` (a UI create is always
  `true`, except `boolean` — there it is always `false`: a boolean cell is
  never null, guaranteed on the backend — and a system column — also
  `false`: the role's value always exists) + `revision` + optional
  `operators?` (an override of the catalog; absent = the package's default
  per-type catalog) + `reference` (`kind: enum | row`, `tableId` — the
  catalog / the linked table, `many`, `displayColumnId?` — the label /
  display, `colorColumnId?` — the enum chip's color, and `junctionTableId?`
  — the `many` junction table, owned by the consumer; absent = the consumer
  keeps no junction) + `numberDisplay?` (`decimals` / `thousands` /
  `prefix` / `suffix` / `allowNegative` — the column's data; the package's
  number formatter reads them).
- **System columns** (`system?: "id" | "created" | "updated"`): a
  consumer's system column reads the ROW's system field (`id` /
  `createdAt` / `updatedAt`), never a cell. The grid renders it read-only —
  selection and copying stay enabled (a copy carries the display text in
  text/plain and the raw wire values in the structured payload: the time
  roles as instants, the id as the row id); writing, clearing, pasting,
  renaming, and options editing are cut off. Order / move / hide /
  "delete" behave like a plain column (the stored `columnOrder` /
  `frozenColumns` / `hiddenColumns` keep the role's seat; "delete" is a
  consumer-side hide of the role: the column leaves the wire and the role
  returns to the add menu; symmetrically, `createColumn` with `system`
  shows the role without a create form — `name` / `type` are placeholders
  and the consumer maps the role itself). The label in the UI is the
  package's i18n label per `system` (`database` namespace, `system.id` /
  `system.created` / `system.updated`); `name` remains the wire identity
  and never serves as the label.
- **Filter UI rules**: no native `select` elements in the database UI — the
  field and value pickers are package popover pickers. The default per-type
  operator catalogs for number / date / datetime / time / enum / row-link
  include `empty` / `not empty`; boolean offers exactly `is` / `is not` (a
  boolean cell has no empty state — there is no empty boolean option). For
  a ref column, `in` / `not in` opens the value list's checkboxes with the
  label chips on the trigger and the id array on the wire; the default ref
  operator catalog is `is` / `is not` / emptiness — `in` / `not in` arrive
  through the `operators` override.
- **Grid view (flat)**: `BridgeColumn` (the display attributes lifted out:
  `refTableId` / `refKind` / `refMany` / `refDisplayColumn` / `decimals` /
  ...) + `BridgeTableDescription { name, columns }` — the hook's view of
  the wire schema.
- **Annotation**: `BridgeColumnAnnotation { operators, valueInput
(text | number | boolean | date | datetime | enum | row-link | none),
valueless }` — the filter builder renders from the annotation; the
  operator picker localizes the display (en / ru) while the wire `op`
  stays English. `CellValueParse = { ok: true, value } | { ok: false,
error }` parses a typed cell / filter value (`null` for an empty string;
  an error means the input is NOT committed — the editor holds or rolls
  back to the last valid value).

## 7. Errors

- `BridgeError` (the typed reject): `code` (the closed 19-code vocabulary:
  `validation`, `invalid_filter`, `invalid_operator`, `invalid_column`,
  `protocol_mismatch`, `limit_exceeded`, `payload_too_large`, `not_found`,
  `forbidden`, `conflict`, `idempotency_conflict`, `idempotency_expired`,
  `operation_unknown`, `cursor_expired`, `replay_expired`, `transient`,
  `unavailable`, `timeout`, `enum.option_in_use`) + `message` (safe — no
  stack trace, SQL, or tenant details) + `retryAfter?` + `path?`.
- The package neither swallows nor retries: the reject is surfaced in the
  UI (an error note + a rollback in the grid).
- **`enum.option_in_use`** — deleting an enum option referenced by live
  cells (by live cell reference) is refused; the replacement migration is
  an explicit separate consumer operation (not performed by the package).

## 8. Reference implementation

- **`createMemoryDatabaseBridge`** — an in-memory bridge living in the
  playground harness (`apps/playground/src/memory-bridge/`); the package
  does not ship it: the consumer must pass its OWN bridge explicitly via
  the `databaseBridge` provider prop (the harness passes the reference one
  explicitly, behind a localStorage wrapper). Without a bridge in the
  editor: the external-form block (`tableId`) renders a "database not
  connected" placeholder (the inline form is unaffected — it has no bridge
  surface), and the `/database` slash command is hidden from the menu. The
  reference is a dev/demo mode, but it is full v2: tables/rows in JS memory
  (cleared on reload), the append-only envelope stream (commit /
  invalidate, seq / prevSeq), replay by `afterSeq`, idempotency
  (replay / conflict / expired), CAS (LWW default), soft-delete column /
  row + restore, enum catalogs as system tables, and `resolveRowDisplay`
  (a dead rowId → `null`).
- **`useDatabaseTable`** — the grid controller: bootstrap (snapshot →
  subscribe → replay → live), page state, error notes (`errorCode` /
  `capabilities`), an event → page refetch over the live subscription, and
  a retryable failed undo entry. A filter-only bootstrap keeps the ready
  rows until the new snapshot arrives (no loading / empty flash); a
  bridge / tableId change is a full bootstrap. A multi-cell selection in
  edit opens a range menu: clear is one `updateRows`, delete is one
  `removeRows` batch — each a single grid undo. The clipboard writes TSV
  plus `application/x-docblocks-database-grid` (the versioned raw payload,
  only for the same `tableId`); external TSV resolves enum options by exact
  label and row links by unique display; changed cells carry the paste
  range frame until the next grid action. A paste that both changes existing rows and
  creates overflow rows requires `mixedBatch`. Without it, the grid reports a validation
  error before any write; it never splits the paste into separate transactions.
- **Standalone surface** (the consumer's own page, not a document block;
  public entry export): **`DatabaseTable`** renders `GridBody` for the supplied
  `bridge` and `tableId`. `readOnly` disables editing; `view` seeds the initial
  state at mount and is not a controlled prop. To persist later changes, merge
  each `onViewChange` patch (`Partial<DatabaseTableView>`) into the saved view;
  omitted fields are unchanged. View fields are `filter`, `sort`, `columnOrder`,
  `hiddenColumns`, `columnWidths`, `frozenColumns`, `rowHeight`, and the
  legacy `name`. The optional `className` applies to the root. `tableSection`
  supplies `getHeaderHeight` / `setHeaderHeight` for the header
  height plus an optional `getRowCount(tableId): number | undefined` for
  the total counter (absent = the loaded `rows.length`; with an active
  filter, a separate loaded-visible badge). It is self-contained: its own
  i18n scope plus a `--docblocks-*` token scope anchored on its own root,
  so it themes standalone on the consumer's page.
  **`useTableList(bridge)`** — catalog reads (`tables: TableRef[] | null`
  until the first successful read, `loading`, `error: BridgeError | null`,
  and a manual `refresh()` — the catalog has no push channel by contract)
  plus the `create(name)` / `rename(tableId, name)` mutations (a fresh
  `operationId` per op, rejections as `BridgeError`, a re-read after each
  mutation).

## 9. Responsibilities

- **The package** (`docblocks-react-ui`): the contract + the grid UI + the
  controller. The contract is type-agnostic, id-agnostic, and
  transport-agnostic (the push channel is a callback). The in-memory
  reference implementation is NOT part of the package.
- **The consumer**: the database (DDL per table), the server (validation /
  normalization, session-scoping, authorization — including the
  `permission_lost` reset signal, operation retention, cursor signing, and
  canonical query fingerprints), the live transport (WS / SSE / polling
  with the same event shape), enum migrations, and orphaned resources
  (tables are never garbage-collected by the package).
