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
  use: `protocolVersion: 2` (literal) plus `capabilities` — a set of
  capability names. **The baseline set (the capability gate — a mismatch on
  any of them is a `protocol_mismatch`; `BASELINE_CAPABILITIES`) is
  `orderedRows`, `snapshotReplay`, `idempotentWrites`, `structuredErrors`,
  `viewInvalidation`** (all required). The optional capabilities — `cas`,
  `rowRestore`, `columnRestore`, `columnSettingsReset`, `columnSummariesV1`, `serverSort`,
  `mixedBatch`, `materializedWindow` — gate only the UI paths that need them; their
  absence is not a mismatch.
- `limits` holds finite, enforced ceilings: `maxFilterDepth`,
  `maxFilterTerms`, `maxPageSize`, `maxBatchOps`, `maxRequestBytes`,
  `maxFrameBytes`, `maxSubscriptions` (the server enforces them with
  `limit_exceeded` / `payload_too_large`).
- The descriptor's `retryHorizonSeconds` is a positive number of seconds
  (fractions allowed) that stays finite when converted to milliseconds.
  The finite `operationRetentionSeconds` must cover that entire window.
  Invalid horizons fail negotiation with `protocol_mismatch`, including
  on subscription readiness and reconnect. The grid uses the shortest
  window confirmed in the current table session, so reconnects cannot
  extend the lifetime of pending writes.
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
  a `PageQuery { filter?, sort?, limit?, summaries? }` (filter — a recursive and/or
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

### Column summaries

With `columnSummariesV1`, `snapshotTable` accepts `summaries: DatabaseSummary[]` and returns
`TableSnapshot.summaries` entries `{ columnId, op, value }`. Compute each requested operation once on the same
**authorized, filtered rows** as the page, before pagination, at `page.asOfSeq`. Validate the request and reject
duplicate column IDs. Omit deleted columns and operations incompatible with the current schema. A continuation
does not request or repeat summaries. Without the capability, the grid reads the remaining pages of the filtered
snapshot for local calculation only when a summary is configured. A failed or inconsistent page never yields a partial total.

- `countEmpty`, `countFilled`, `percentEmpty`, `percentFilled`, `unique`: missing cells, `null`, `""` and empty arrays
  are empty; zero and false are filled. Percentages are numbers from 0 to 100. Unique counts exclude empty values;
  multi-reference cells compare as sets of IDs. Formula errors are excluded from all calculations, including denominators.
- `max`, `min`, `average`, `sum`, `median`: numeric columns and ratings, excluding empty cells. An even median is the mean
  of the middle pair. Exact integer and decimal aggregates use decimal strings, with division rounded half away from zero
  to 18 fractional places. Counts, percentages, ratings and classic numeric aggregates use JSON numbers.
- `earliest`, `latest`: dates and timestamps, including system timestamps, return the original date or instant string.
- With no contributing rows, counts, percentages and sums are zero. Other operations return `null`.

The package exports `summaryOps(column)` and `summarizeRows(columns, rows, requests)` for consumers with a complete
filtered row set. These helpers take grid columns (`BridgeColumn`, including `exactNumber` for projected numbers)
and wire rows. The grid stores only selections in `summaries` on the block or standalone view, or in a named view's `grid`.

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
  id never triggers a new mutation). Grid writes check status under the
  original ID on `idempotency_expired` or `operation_unknown`, or instead
  of sending a retained attempt older than `retryHorizonSeconds`. A matching
  committed receipt settles the write. Without confirmation the grid refreshes
  the snapshot and discards the failed attempt and any affected undo/redo
  history. Another edit requires explicit user action. The UI reuses the attempt's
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
  re-subscribe); a failed undo entry stays retryable unless its operation or inverse has expired or its status is unknown.

## 6. Catalog and schema

- **Catalog**: `listTables` lists visible tables, excluding system tables; enum catalogs are reachable by id.
  `createTable({ name, system? }, ctx)` creates an empty table with a consumer-assigned id and a non-unique name.
  `renameTable(tableId, { name }, ctx)` updates the shared name for every referencing block. `describeTable(tableId)`
  returns a `TableDescription` (`table: TableRef`, `columns: Column[]`, and `schemaRevision`).
- **Schema**: `createColumn` inserts after `afterColumnId` or at the end. With `enumOptions`, the consumer atomically
  creates the hidden catalog and any `many` junction table, returning their ids in the column's `reference`; the client
  does not create or name catalog structures. `updateColumn` renames via the `name` key. `deleteColumn` is a soft delete:
  the definition, anchor position, and row values are preserved. The `field.deleted` event carries `before`.
  `restoreDeletedColumn` (capability `columnRestore`) restores the schema, position, and values.
- **Clearing column settings** (`columnSettingsReset`): a bridge that advertises this optional capability accepts
  `ColumnUpdatePatch.clear` for `operators`, `reference`, `rating`, and/or `numberDisplay`. Cleared attributes are removed
  and omitted from returned columns, not stored as `null` or replaced with defaults. Omission from the patch leaves
  an attribute unchanged. A supplied `reference` or `numberDisplay` replaces the object; the grid builds replacements
  from the current schema to preserve nested keys it did not edit.
  The bridge rejects unsupported clear keys or attempts to set and clear the same attribute with `validation`.
  Sets and clears share one atomic column update, with CAS when supplied and idempotency over the entire patch.
  A changed column gets new column and schema revisions and a `field.updated` event. Clearing an absent setting alone is a no-op.
  Without the capability, the grid never sends `clear`. Undo can remove a nested key from an existing object by
  replacing it. For an edit that would require `clear` to undo, such as adding the first number display, the grid
  blocks undo and redo before sending the write, including a CAS retry. A confirmed commit clears both stacks;
  a rejected write leaves them intact. History stays blocked until all such writes in the grid session settle.
  In-flight operations started before a committed boundary cannot restore old entries.
- **Column (wire)**: `id`, `name`, `type`, `position` (zero-based), `nullable`, and `revision`. Type names may be
  standard PostgreSQL names or consumer-defined names; the consumer maps them to DDL and cell editors. The UI creates
  nullable columns except for boolean and system columns, whose values must exist. `operators?` overrides the per-type
  catalog. `reference` holds `kind: enum | row`, `tableId` (catalog or linked table), `many`, `displayColumnId?` (label),
  `colorColumnId?` (enum chip color), and `junctionTableId?` (consumer-owned junction, when present). `numberDisplay?`
  supplies the formatter with `decimals`, `thousands`, `prefix`, `suffix`, and `allowNegative`.
- **User** (`user`): one opaque, nonblank user ID, not a display name. The host scopes user searches and validates IDs
  independently of the mention UI. Filters compare IDs, not formatted labels.
- **Rating** (`rating`): a JSON integer from 1 through `rating.max` in both profiles. The optional `Column.rating`
  object has `style` (`star`, `heart`, `thumbs-up`, `flag`, or `smile`), `color` (`#RRGGBB`), and integer `max` (1–100).
  Omission means a gold star with maximum 5. Updating the object replaces all three settings. Reject a lower maximum
  that would invalidate retained scores rather than silently truncating data.
- **Contacts** (`url`, `email`, `phone`): strings, with text filters. The grid only links HTTP(S) addresses, simple
  email addresses and telephone numbers. Unrecognized values remain editable text.
- **System columns** (`system?: "id" | "created" | "updated"`) read the row's `id`, `createdAt`, or `updatedAt`,
  never a cell. They are read-only: selection and copying remain available, with display text in `text/plain` and raw
  row ids or instants in the structured payload. Writing, clearing, pasting, renaming, and options editing are disabled.
  Order, move, hide, and delete use the same controls as other columns; `columnOrder`, `frozenColumns`, and
  `hiddenColumns` retain the role's position. Delete hides the role on the consumer side, removing it from the wire and
  returning it to the add menu. `createColumn` with `system` shows the role without a form; the consumer maps the role
  and ignores placeholder `name` and `type` values. The displayed label comes from `system.id`, `system.created`, or
  `system.updated` in the `database` i18n namespace, not from the wire `name`.
- **Filter UI rules**: field and value pickers are package popovers, not native `select` elements. The default catalogs
  for number, date, datetime, time, enum, and row-link include `empty` and `not empty`; boolean offers only `is` and
  `is not`. `in` and `not in` are available for references through an `operators` override, not by default. They use
  checkboxes in the value picker, label chips on the trigger, and an array of ids on the wire. The default reference
  catalog contains `is`, `is not`, `empty`, and `not empty`.
- **Grid view (flat)**: `BridgeTableDescription { name, columns }` is the hook's view of the wire schema. Its
  `BridgeColumn` flattens display attributes such as `refTableId`, `refKind`, `refMany`, `refDisplayColumn`, and `decimals`.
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
- `toBridgeError` preserves explicit `BridgeError` instances and copies public
  fields from recognized wire errors. Adapters must supply safe messages for
  both. In classic and projected sessions, unknown rejections become
  `unavailable` with the message `The request failed.` and no original cause.
  Keep private diagnostics inside the adapter. A transport failure does not
  prove a write failed; reconcile it using the original operation ID.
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

- **The package** (`docblocks-react-ui`) provides the contract, grid UI, and controller. The contract is type-, id-,
  and transport-agnostic (the push channel is a callback). The in-memory reference bridge is not part of the package.
- **The consumer** owns the database (per-table DDL), server (validation, normalization, session scoping, authorization,
  `permission_lost` resets, operation retention, cursor signing, and canonical query fingerprints), live transport
  (WS, SSE, or polling with the same event shape), enum migrations, and orphaned resources. The package does not
  garbage-collect tables.
