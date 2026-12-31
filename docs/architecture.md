# Architecture

Deep architecture reference for the docblocks packages: the two-package
layout, the core's API layers, every subsystem's contract, the data &
state model, and the render / re-render contracts.

## Architecture

Two npm packages: `docblocks-core` (headless engine)
and `docblocks-react-ui` (the React rendering + editing layer).

### Core: the three API layers

Source layers, bottom → top; an upper layer imports only a lower one
(`schema` ← `core` ← `sync`, enforced by lint/typecheck; cross-layer imports
go through the `@docblocks-core/<layer>` aliases):

- **Semantic API** (`packages/core/src/core/`) — the only path for normal
  editing. Commands are translated into `Y.Doc` mutations inside
  transactions; `doc.transact` batches N commands into one undo step and one
  wire update. The current command surface (public `Doc` methods,
  `packages/core/src/core/doc/doc.ts`):
  - structure: `insertBlock`, `updateBlock`, `moveBlock`, `removeBlock`,
    `changeBlockType`;
  - text: `insertText`, `deleteText`, `setMark`, `unsetMark`, plus the
    cross-block range ops `deleteTextRange` (returns the caret seam) and
    `setMarkRange` (per-block segments of the range's DFS chain, one
    transaction);
  - meta: `setTitle`, `setAvatar` (absent/empty = cleared; a set of the
    current value is a no-op — no write, no undo step), `setAttribute` /
    `removeAttribute` (the doc-attributes — the `meta.attributes` record;
    a set of the current value is a no-op; a reserved key (a doc key or an
    Object.prototype key) or a value outside `string | number | boolean |
string[] | MentionRef | TypedAttributeValue` — `InvalidAttributeError`), `lastUpdatedAt` (the live read of
    the Yjs-only `meta.updatedAt` — never in the JSON);
  - canvas: `setGeometry` (partial patch merges, the result must be
    complete; `null` removes; equal-value set is a no-op) and `setZOrder`
    (see the canvas z-order below);
  - database inline-form rows: `insertRow`, `setCell` (value validated
    against the column type), `removeRow`, `moveRow`, and
    `setDatabaseTable` (the external-form move — the inline rows and schema
    leave the document, the block keeps the `tableId` plus its other attrs,
    one transaction; re-linking an external block to another table changes
    only the reference);
  - table row/column: `insertTableRow` / `removeTableRow` (the last row
    converts the table into a paragraph in place) / `moveTableRow` /
    `duplicateTableRow` / `clearTableRow` / `setTableRowColor`, and
    `insertTableColumn` / `removeTableColumn` (the last known column converts
    the table into a paragraph at the same ID; a surviving concurrent column
    keeps the table and exposes any typed paragraph beside it) /
    `moveTableColumn` / `duplicateTableColumn` /
    `clearTableColumn` / `setTableColumnColor` / `setTableColumnWidth`;
    the cell merge/split: `mergeTableCells` (the rectangle's top-left cell
    becomes the anchor, the covered cells and their content drop) and
    `splitTableCells` (the anchor keeps its content, the restored cells stand
    empty). Both read `resolveTableGrid` (`core/read/table-grid.ts` over the
    `readBlock` path) instead of counting cells: a merged region's row is
    legitimately shorter than the column set. The grid's placement lives in
    `schema/table-grid.ts` (the validator and the renderer share it); the
    read-path `normalizeMerges` (`schema/table-merges.ts`) re-derives a stale
    span over `fromJSON` / `loadDoc` before validation, like the canvas
    z-order's mirror.
  - The render (`blocks/table/`): the anchor `<td>` carries `colSpan`/
    `rowSpan` from the cell's own attrs (the covered cells stand no `<td>` —
    the browser's table layout draws the rectangle), so a merge repaints
    through the row/cell snapshots, not the table block. The hover and the
    cell range read the grid (`resolveTableGrid`), never the DOM's
    `cellIndex`/`rowIndex`; the range is the store's `tableRange` view slice
    (the corner grip's drag), the menu's Merge/Split commands work over it.
  - Commands validate first and throw typed errors (`UnknownBlockError`,
    `InvalidAttrsError`, `InvalidRangeError`, `InvalidGeometryError`,
    `ExternalDatabaseError`, …) — no silent no-ops.
- **CRDT level** — the public power-user API: `encode` / `encodeUpdate` /
  `applyUpdate`, `toJSON` / `fromJSON`, `loadDoc` (snapshot bytes, the
  `meta.v` major checked on the RAW binary before any conversion — a stored
  v2 must never be read silently as v1). `doc.raw: Y.Doc` is an explicit
  escape hatch and is not guaranteed.
- **Transport** (`packages/core/src/sync/`) — the `SyncProvider` interface +
  `WsSyncProvider` (standard y-protocols over WebSocket as-is — sync
  step1/step2/update + awareness, wire-compatible with a standard
  y-websocket / pycrdt server). The provider owns an internal `Y.Doc` every sent/received
  update is applied to, so `getLocalStateVector` is honest with or without
  an attached app document; a received update stands the app first (the
  `onUpdate` listeners), the internal doc mirrors it only if no listener
  threw. A separate document accumulates only accepted incoming updates for late
  `onUpdate` subscribers. Local updates buffered offline remain available for the
  next handshake but do not enter that replay unless received from the wire.
  `maxPendingBytes` (4 MiB by default) flags offline byte-count overflow
  without truncating the coalesced state sent on open. `maxFrameBytes`
  (16 MiB by default) caps each incoming message. An oversized message is
  discarded before decode or apply; the provider closes the connection, then
  invokes the optional `onFrameTooLarge({ frameBytes, maxFrameBytes })`.
  Reconnection is explicit; a larger snapshot requires a new provider with a
  higher receive limit. `connect()` signals socket open and step1 sent, not
  sync completion. `attach(doc, provider)` is the glue: it routes doc ↔
  provider with the origin-based suppression (the local origin symbol + the
  undo-manager origin are the local client; remote applies commit without
  an origin), registers the remote subscription BEFORE the bootstrap send
  (a synchronous provider answer to the send would stand lost otherwise),
  and bootstraps the session with the full state (`provider.sendUpdate(doc
.encode())` — incremental-only sync black-holes over the Yjs
  `pendingStructs` gotcha). `attach` does
  not call `provider.connect()` and does not route awareness (a direct
  application↔provider channel); `detach` releases routing only.
  - Primary data flow: app command → local transaction → Y.Doc mutation →
    encoded update → `provider.sendUpdate`; remote update → `applyUpdate` →
    `onChange` → the react-ui store's `applyChange` → pointed re-renders.
    Every local transaction stamps the Yjs-only `meta.updatedAt`, so ANY
    transaction produces a wire update.
  - Core reactivity (one emission per Yjs transaction,
    `packages/core/src/core/events.ts`): `onChange` (every transaction),
    `onRemoteChange` (the non-local-origin ones only — the wire's applies
    and the escaped `raw` commits; the feed the consumer's write-back guards
    hook into), `onBlock(id)` (a fresh snapshot when the block is in
    `change.blockIds` and still exists), `observeText(id)`. `Change`
    carries `blockIds` (own fields or the children list; the parent of an
    added/removed block included) + `metaChanged` (the title, the avatar,
    or the attributes; the Yjs-only `updatedAt` never counts).
- **Undo/redo** — one `Y.UndoManager` per Y.Doc, package-internally
  (`packages/core/src/core/history.ts`); only local-origin transactions are
  tracked (`captureTimeout: 0` — every local transaction is its own undo
  step; batching happens only through `Doc.transact`). `doc.transact`
  rollback: a failed batch undoes the captured step and clears the redo
  stack so redo cannot resurrect the failed batch (observable state
  converges; the wire rollback is best-effort).

Single source of truth: the `schema` layer owns the block/marks registry
and the generated discriminated-union types; `core` reads and writes only
plain typed objects.

### The react-ui boundary

`docblocks-react-ui` builds strictly on core's public API (commands,
subscriptions, the selection view) and never imports `yjs` (CI-enforced).
It depends on `docblocks-core`, `react`, and the rendering peers
(`framer-motion`, `mermaid`, `pdfjs-dist` — all REQUIRED) as peers
(a single core copy in the consumer's graph): `framer-motion` is imported
by the base entry (the page view IS the motion row layer — the rows' render
and the drag-reorder over the framer's `Reorder`); `mermaid` and
`pdfjs-dist` are used only through the `./mermaid` / `./pdf` subpaths —
the subpath's wiring stands opt-in, not the peer (the base entry never
imports them; subpath isolation, see below).

`EditorProvider` (`packages/react-ui/src/editor-provider/`) owns the
per-instance lifecycle: the zustand store (the doc projection), the
selection view, the doc/selection/awareness subscriptions, and the
customization context. Props (each with the inheritance posture — an
explicit value wins, then the enclosing provider, then a default):
`blockRenderers` (a consumer renderer for a type replaces the built-in one
— replacing a text-editable type swaps the whole block view, the editing
affordance included), `blobStore` (the blob bridge),
`databaseBridge` (the consumer's bridge; without it the external-form
database block stands the not-connected placeholder — the package ships
no default bridge), `syncEmbedResolver`,
`pdfPreview` (a `pdf`-subtype image's first-page renderer; the native
iframe stands when absent), `mentionProvider` (the `@` picker's catalog),
`embedSandbox` (the default policy stands the maximally restrictive
sandbox — the empty string: no scripts, opaque origin, no parent reach; an
interactive / same-origin embed is the explicit grant over the policy),
`rootBlockId` (the subtree entry; the sync-embed's
scoped view), `commandPalettePlaceholder`, `accessLevel` (the
`"viewer"` / `"editor"` stand — the consumer's session state, never the
document's data; the viewer stands the forced `published` mode + the
security stand — the reader's browser receives the published snapshot AS
the `doc`, the live document stands never passed to it), `mode` (the
`"edit"` / `"view"` / `"published"` stand), `publishedDoc` (the published
snapshot — the editor's published stand's read-only source; the absent
stand renders the `NotPublishedPlaceholder`),
`hiddenAttributes` (the doc-attributes panel's hidden key names — the
read-only `view`/`published` stands only),
`docTags` (the consumer-owned tags' contract — the chips over the passed
list + the add affordance's click over the consumer's creation's UI + the
chip's removal / the chip's click events; the tags are never document
data — the `tagEditor`'s removal stands the breaking 0.10.0 change),
`renderAttribute` (the consumer's value-zone renderer
over the attributes panel's keys — the `null` / the absent stands the
built-in editors),
`attributeTypePicker` (the consumer's type-picker UI over the panel's
custom-attribute add's popover — the built-in picker's replacement)). `doc`
and `rootBlockId` must not
change after mount (throw — remount via a `key` change is the sanctioned
switch). The context also carries the sync-embed cycle guards: the
ancestor-docId chain (the visited set) + `embedDepth`
(`MAX_EMBED_DEPTH = 8`, `blocks/SyncEmbedBlock.tsx`).

The view: `Editor` (`packages/react-ui/src/Editor.tsx`) is drop-in under
the same provider — the same editor root (the focus/keyboard scope), the
same editing wiring, the same presence overlay. The page view IS the
motion row layer (the required `framer-motion` peer — the former
`MotionEditor` export + the `./motion` subpath stand removed).
`view: "page" | "canvas"` (the
`DocHeader`'s controlled switcher writes nothing to the data — the view is
view state, like the selection).

### Sync-embed

The consumer passes `syncEmbedResolver` (returns the master `Doc` or
`null` → the broken placeholder; a cycle → the cycle placeholder). The
renderer mounts a nested `EditorProvider` with the subtree mode via
`rootBlockId` (`blocks/SyncEmbedBlock.tsx`), so the embedded content is a
fully editable doc with its own selection/undo; the nested provider
inherits the enclosing renderers/resolvers through the context (a
sync-embed inside the rendered master must resolve too). The ref is a
`ref: { docId, blockId }` attr (weak, non-cascading). Core stays
schema-only — cross-doc resolution is consumer-side.

### Database (inline + external form over the bridge v2)

Rows are DATA, not blocks. Two forms, mutually exclusive (the validator's
cross-field branch — the mixed shape is rejected):

- **Inline form** — `columns` + `rows` (row id → column id → cell value) +
  `rowOrder` are fields of the block; field-level CRDT merge, no block
  machinery per row. The row commands are the core's
  `insertRow`/`setCell`/`removeRow`/`moveRow`; columns go through
  `updateBlock`. Cell types: `text | number | checkbox | select |
multi-select | date | user | rating | url | email | phone` (a `select`/`multi-select` column carries its
  `options` strings). The renderer (`blocks/DatabaseBlock.tsx`) stands the
  placeholder card (the column names + a live row count) — the package
  ships no inline-form grid.
- **External form** — the `tableId` attr references the consumer's
  relational table; the rows and the schema live there. The block holds
  the reference and its view settings, including the filter, sort keys, column order,
  visibility, widths, pinned columns, summary operations, and row height. These settings are undoable CRDT
  data; see the [database block format](data-format.md#36-database) for the stored fields.
  The inline row commands refuse the external form with the typed
  `ExternalDatabaseError`; a raw `updateBlock({ tableId })` onto the
  inline form is rejected (the post-patch cross-field check — attrs are
  never removed, so the mixed state is impossible). The block renders the
  live grid (`DatabaseGrid`) over the `useDatabaseTable` controller.
  The standalone's surface (the consumer's own page, not a document
  block): the `DatabaseTable` component (the same
  `GridBody` over the bridge's table id — the view's attrs stand the
  internal's state + the `onViewChange`'s patch persistence) + the
  `useTableList` hook (the `listTables`'s catalog read + the create /
  rename's mutations; a relink over the bridge's identity re-reads the
  catalog — the previous bridge's state stands never carried onto the
  relinked one); the `GridBody`'s view-attrs' write stands the
  `onViewChange` callback (the block's wrapper: one `updateBlock` per
  change, the CRDT / undo stand unchanged).

The `DatabaseBridge` contract (`packages/react-ui/src/database/bridge/`,
the versioned contract — the former event-based surface is gone):

- **Protocol negotiation** — `describeProtocol` stands the
  `ProtocolDescriptor` (protocol version 2 + the capabilities + the finite
  limits + the retention horizons). The client gate
  (`validateProtocolDescriptor`) rejects the version mismatch / a missing
  baseline capability with the structured `protocol_mismatch` (the silent
  downgrade is not a stand). The baseline set
  (`orderedRows`, `snapshotReplay`, `idempotentWrites`, `structuredErrors`,
  `viewInvalidation`) every conformant bridge declares; the optional set
  (`cas`, `rowRestore`, `columnRestore`, `serverSort`, `mixedBatch`,
  `materializedWindow`) gates the UI's paths.
- **Wire shapes** — `TableRef` (the catalog entry; the `system` flag marks
  the hidden system table), the schema's `Column` (the Postgres-typed
  column; the `reference` relation: `refTableId` + the ref kind —
  `enum` / `row`, `many` = the array; the enum column's options stand the
  referenced system table's rows, the option's row id IS the cell value),
  the `RowWire` (the stable id + the finite IEEE-754 `orderKey` + the
  revision + the cells — the page's rows are the ORDERED array, never an
  id-keyed record), the `TableSnapshot` (the schema + the first page over
  one consistent snapshot; its `page.asOfSeq` is the `R` both represent),
  and the per-table `TableEvent` envelope (the append-only outbox: the
  `seq`/`prevSeq` chain, the `commit` / `invalidate` kind; one committed
  transaction → one envelope; the `commit` kind carries the ordered nested
  domain events, the `invalidate` kind carries `events: []` — the
  server's reset / the large rebalance; delivery at-least-once, ordered
  per table, deduped by the applied `seq`).
- **Writes** — every write carries a FRESH `operationId` (the
  client-issued idempotency key over `newMutationContext`, the optional CAS
  `expectedRevision`; the absent one selects the LWW default): a repeated
  id with the same body returns the stored receipt, a different body
  rejects with `idempotency_conflict`, an id past the retention horizon
  rejects with `idempotency_expired` (never re-executed);
  `getOperationStatus` reconciles a lost response (the committed receipt /
  the pending stand / `operation_unknown` — an unknown id is never a new
  mutation). The atomic mixed `batchRows`: the ordered `create` /
  `update` / `delete` / `move` `ops[]` commit as ONE transaction (either
  the whole batch or none; the failure carries the first unexecutable op's
  index + code and publishes no partial envelope); the order-key
  allocation (the head = the right bound − 1, the middle = the mean, the
  tail = the left bound + 1, over the RETAINED rows — a tombstone keeps its
  key) + the IEEE-754 midpoint collapse stand the full baseline rebalance
  in the same transaction. `delete` is a soft delete (the tombstone keeps
  the cells + the order key); the consumer's physical GC
  (`gcTable`) drops tombstones invisibly (no envelope, no head advance).
  `undeleteRows` (one atomic restore; the row past its physical GC stands
  the safe `not_found`), the column's soft delete
  (`deleteColumn`/`restoreDeletedColumn` — the definition + the position
  and the cell values stay preserved), `renameTable` (every block over the
  `tableId` stands the new name live), and the in-use enum option's delete
  refusal (`enum.option_in_use` over a live `kind: "enum"` cell's
  reference — the explicit replacement migration is the consumer's
  separate operation).
- **Reads** — `snapshotTable` is the SOLE initial read; `queryNextPage`
  only follows it over the opaque keyset cursor (signed, bound to the
  table, its `R` and the normalized query's `queryFingerprint` — the
  client never constructs one; any commit that advanced the table's public
  head after `R` rejects with `cursor_expired` — the fresh snapshot the
  recovery). `subscribeTable` opens only after the snapshot resolves (the
  `afterSeq: R` replay cursor; the server replays every `seq > R` in order,
  then continues live). `resolveRowDisplay` stands the row-link's display
  (the join in the consumer backend; the missing/deleted target stands
  `null`).
- **Failures** — the structured `BridgeError` (the stable machine-code
  vocabulary + the safe message, the optional `retryAfter` / the field
  `path`). The client's rule per group: `not_found` / `forbidden` stop +
  clear; `conflict` rebaselines; the idempotency codes never a silent new
  operation; `cursor_expired` / `replay_expired` discard the page + the
  fresh snapshot. Cursor expiry does not end the editing session or clear
  its undo history. A retry of an ambiguous mutation is an idempotent
  replay only when it uses the original `operationId`. The grid preserves
  that ID for table rename undo/redo and create-row, create-column and
  paste-batch redo; other history operations may issue a new write.

The in-memory REFERENCE bridge is the consumer's own implementation
(`createMemoryDatabaseBridge`, the harness's
`apps/playground/src/memory-bridge/` — the package ships the contract +
the UI only; the bridge is a stand for the consumer's backend; single-process by design: the bootstrap, the envelope outbox, the
order-key allocation + rebalance, the idempotency receipts, the soft
delete; NO cross-tab sync — the consumer's backend is the real authority).
The harness passes it explicitly via the `databaseBridge` prop (shared
across the page's panes, over the `persistent-bridge` localStorage wrapper).

The embedded and standalone grids share a table session in `packages/react-ui/src/database/use-database-table/`.
When the host supplies a projected handle with its original offer, `GridBody` uses that handle directly.
Otherwise, if `openProjection` is available, it opens an isolated `exact-v1` handle per bridge and table.
The session key includes the explicit offer values, so changing profiles discards the old subscription and history.
The session validates the profile in both `describeProtocol` and subscription `ready` before exposing data.
Changing a view replaces the subscription but keeps the handle; a disconnect invalidates outstanding edits and
requires a fresh confirmation. Reference catalogs also gate their own reads and edits. The public
`useDatabaseTable` hook retains the classic protocol 2 contract for custom grids.

The external-form provider manages the following state per `tableId`:

- the bootstrap stands the normative order — `describeProtocol` →
  `validateProtocolDescriptor` → `snapshotTable` (the `R`) →
  `subscribeTable(afterSeq: R)`; a `commit` and an `invalidate` envelope
  both stand the page REFETCH (the fresh snapshot over the fresh `R` — the
  in-place refill is not a stand; the live subscription stays alive over
  the refetch). The stream ignores sequence numbers at or below its head.
  A broken `prevSeq` chain triggers a fresh snapshot and subscription;
- the optimistic layer (the local apply before the bridge call, the
  rollback to the pre-operation snapshot + the refetch on a reject);
- the inserted row's transient stand over the active filter: the hook
  carries `pendingRow` + `dismissPendingRow(rowId?)` after the create's
  receipt, keeps its cells and CAS revision over filtered snapshots, and
  clears it when the row enters the page, on dismissal, delete, undo/redo,
  or a filter/table rebootstrap. The grid render-appends it without
  changing the server row count or pagination and seats the first visible
  cell's edit session; the outside/focus teardown commits before the
  transient row unmounts;
- the per-(bridge, tableId) undo/redo stacks — the forward-only inverse
  operations (the update's inverse covers the edited keys only; the
  batch's `updateRows` / `pasteRows` stand ONE entry — the multi-row clear
  stands back over the single undo; the removal's inverse is the
  `undeleteRows` when the `rowRestore` capability stands, else the removal
  is not undoable and never enters the stack; the column deletion's
  inverse is the `restoreDeletedColumn` over `columnRestore`); a FAILED
  inverse / forward LEAVES its entry on the stack (the retry stand). The
  doc-undo does not cover the table rows;
- the cell's draft session's commit pins the open-time row revision over
  `updateRow`'s `expectedRevision`: the mid-session refetch re-baselines
  the live revision map (the peer's commit), so the stale pin's CAS stands
  the bridge's `conflict` rejection (the peer's value stands), not a
  silent overwrite.

The result carries `phase` (`loading | ready | broken`), the structured
`errorCode` + the negotiated `capabilities`, the live rows + revisions,
and the write surface (`insertRow`, `updateRow`, `updateRows`, `pasteRows`
— the mixed paste: the visible rows' updates + the overflow's creates,
ONE `batchRows` —, `removeRow`, `moveRow`, `addColumn`, `updateColumn`,
`deleteColumn`, `renameColumn`, `renameTable`). The grid layout is a
single CSS grid (the header row and the data rows share the column
tracks; a column without a committed width stands the fixed 160 px default —
the grid's content width is the tracks' sum, so a wider table scrolls
horizontally over the ScrollArea and a narrower one never stretches; the
trailing rail — the rows' menu and the header's add-column — stands sticky
right, the columns scrolling under its opaque fill); the Columns popover
lists all columns, toggles `hiddenColumns`
(the last visible column stands guarded), and reorders by grip drag or
ArrowUp/ArrowDown. Both it and the header drag commit the full
`columnOrder` permutation (hidden ids keep their slots) and rebase the
visible positional `columnWidths`; the ref-table data (the enum's option labels/colors, the
row-link's displays) refreshes on the ref table's live events
(`use-ref-tables.ts`) and stands a loading placeholder over its first
load — the ref cells and the filter's value trigger show a skeleton, never
the raw row id; a loaded table missing the referenced id keeps the lenient
raw stand (a dead option / linked row). The filter is the recursive and/or
`DatabaseFilterPayload` (a block attr, the contract query's `filter` over
the `snapshotTable` read); the package ships the annotation-driven
`FilterBuilder` (`packages/react-ui/src/database/filter-builder/`) — the
result → `updateBlock({ filter })`; the toolbar's sort control edits the
ordered `sort` keys (the same draft + Apply stand; `updateBlock({ sort })`). A column's delete
prunes the view first (the filter's conditions and the nested groups left
empty, the sort keys, the column-order / hidden entries, the positional
width — one doc write; a failed delete rolls it back), so the refetch never
sends the deleted column; the rendered view derives over the live schema.
The grid's failed writes stand the overlay error note (the consumer's
localized `BridgeError.message`, the × without auto-hide, the `data-code`
hook); the hook's `error`/`errorCode` are the same state for consumer-owned
surfaces. A stale view (a column deleted outside the grid) heals on the
bootstrap: the
read's `invalid_*` rejection stands a `describeTable`, the view's
normalization over it and the retry. Only an editable grid persists the repaired attrs;
a read-only grid uses the normalized query without a document write. Column patches carry
the live revision (`ctx.expectedRevision`): `conflict` → a schema re-read +
one retry.
and the hook re-reads over the wire's `SortInput` (`fieldId` keys). The
system columns (`Column.system` `id` / `created` / `updated`) read the row's
own fields (the id / `RowWire.createdAt` / `updatedAt`), stand read-only
(the cells keep the selection and the copy; every write path skips them),
render the id in the monospace and the instants over the UI locale (the
ordinary date / datetime cells use the same formatter), and
order / move / hide / "delete" like the plain ones (the stored
`columnOrder`, the frozen list and the columns popover keep the role's
seat; the header menu's delete stands the consumer's hide — the role
leaves the wire and the add-column menu lists the roles the schema does
not carry; `createColumn` with the `system` role shows a role). The operator / value-input catalog
derives from the `BridgeColumn`'s Postgres type (`columnAnnotation`,
the consumer's `operators` override always wins). The condition's field,
operator, and value are the package's popover pickers (no native `select`):
the field lists the columns, the enum / row-link values reuse the cell
editors' option / row lists (the display label on the trigger, the ref's id
in the payload; the `in` / `not in` stand the list's checkboxes with the
labels' chips and the id array), and the boolean value stands exactly two options with no
empty's entry — a boolean column is created non-nullable (`nullable: false`)
and its catalog keeps the `is` / `is not` operators only. The enum's options stand
the system table's rows (`ENUM_OPTION_NAME_COLUMN` /
`ENUM_OPTION_COLOR_COLUMN`; the row's id stands the option's identity,
the `name` cell the label, the `color` cell the chip's hex; the
`ENUM_OPTION_PALETTE` over the form's color pick) — the DICTIONARY is the
consumer's structure: the column create carries `enumOptions` and the
consumer creates the hidden table (and the `many` junction where it keeps
one), returning the ids in `reference` (`tableId` / `displayColumnId` /
`colorColumnId` / `junctionTableId?`); the package creates and names no
catalog structures and reads/edits the label / color columns by the
declared ids (the `name` / `color` names stand the legacy fallback).

### The native `table` block

The cells are mini-docs (a flat page sequence per cell, only LEAF types may
live inside — `LEAF_BLOCK_TYPES`: paragraph, heading, callout, code, image,
file, embed, sync-embed, divider, database; the canvas types are NOT
cell-eligible). A cell may also carry its own runs (`content` — the v1
text-cell shape: `insertText` on the cell is valid); the renderer stands
the own runs as an editable layer at the top of the cell with the inCell
gesture model (Enter = a soft line break, Backspace at the line start is a
no-op, the paste is plain text only); a wholly emptied cell drops the
layer and stands the activation layer (a local contenteditable that keeps
the caret without writing to the doc — the first input commits one
transaction creating the paragraph, merging into a concurrently arrived
one — so an empty cell is data-empty, no wire traffic).

The table's column set is the `columnOrder` field — a shared CRDT array of
stable column ids (the count is derived; the `cols` scalar is gone) — and
each cell binds its column via the `columnId` attr (the insert path sets it
automatically from the cell's position in the row's columnOrder; the
strict validator checks the binding). The `columnWidths` positional array
in the JSON is stored identity-keyed (a `Y.Map` of `columnId → width` under
`attrs`, eagerly allocated on table creation; derived at read time — an
absent key stands the default width, min 50): a per-key LWW op, so a
concurrent width-set + column-move converge (a positional array's element
ops would not). Saved bytes that predate the map stand a shared top-level
`tableWidths` aux map (keys are JSON `[tableId, columnId]` tuples) — a
mapless table stands its aux entry and mirrors it into the canonical map in
one transaction (the canonical map stays authoritative; the mirror covers
the columns a lost concurrent map creation orphaned), while a table whose
eagerly allocated map stands uses the canonical map alone (no stale mirror
can resurrect a width an old client removed; the aux never reaches the
JSON). A short row
(fewer cells than `columnOrder`) is a valid concurrent row × column race
residue the validator tolerates; the column ops stand over (they skip the
missing cell). The row/column commands above are element-level Yjs
operations (one transaction each); the cell background is the column color
over the row color (both layers stand in the cell attrs, the column wins).
The slash `Table` command inserts the default table after the caret block
in the same transaction as the phrase deletion and seats the caret in the
first cell. The long word breaks inside the cell in every mode: the break
(`overflow-wrap: break-word`) stands on the text block's inner, the cell's
own content layer, and the activation layer — the editable region gets it
from the browser's editing default, and the read-only modes have no such
default to inherit (without the class the word spilled onto the neighbor
cell over the view / published stands).

### Canvas (v2)

The optional `geometry` field on ANY block (`{ x, y, w, h }` — x/y are
CENTER coordinates, the anchor is the center; a schema-level field, NOT
attrs) — ignored in the page view (the block flows), the position in the
canvas view; a block without a geometry has no canvas placement (the
renderers synthesize a default box at the origin — the page miniature the
default page size 720×960, every other element 100×100; the move commit
writes a complete patch from the effective snapshot).

Canvas editing uses a 10-world-pixel grid and 20-pixel dot spacing. Ordinary
boxes align their centers to the grid and their dimensions to multiples of 20;
pen strokes align only their centers. Free connector endpoints, waypoints and
sectors align to the grid; edge anchors use grid-spaced positions along their
sides. On editable canvas entry, off-grid existing geometry and routes are
repaired together by `Doc.applyMaintenancePatches`: one synced transaction outside
undo history. An aligned document makes no write, and read-only entry does not
repair data. Consumers persist the maintenance update with other document
updates; the JSON format version does not change.

The canvas element set (`packages/core/src/schema/canvas-registry.ts`):

- `surface` — the canvas container (a document may hold page blocks AND a
  surface — page + canvas at once; `root` accepts it). Its `children`
  order IS the z-order — the only such case in the schema (every other
  container's children order is the reading order). A nested `surface` is
  not allowed.
- `shape` — `variant: rect | rounded | ellipse | diamond | cylinder |
cloud` (the `line` variant is gone; legacy data keeps its
  figure in the lenient render) + the paint attrs (`stroke`/`fill`/
  `strokeWidth`/`strokeStyle`/`opacity`) + `points?` freehand + the
  shape's TEXT (`text` — a plain string, soft breaks as \n, no
  runs / marks; `fontSize?` 8–512 / `fontFamily?` (the self-hosted set's
  name, `SHAPE_FONT_OPTIONS`, or a consumer-loaded font's name) /
  `textColor?` / `textStyle?` (the 300/400/600 weights × the slant) /
  `textAlign?`; the text is an HTML overlay over the figure, rendered
  box-proportional in real time so the figure follows the resize handle).
- `connector` — the edge-to-edge line: `start`/`end` weak refs (a ref may
  carry the optional `port` (`north | east | south | west`) + `portT?`
  (the 0–1 position along the side; absent = 0.5) — or the endpoint stands
  as a FREE point (`x`/`y` together, canvas px, the world space — the
  surface's geometry stands no shift; the `port` on a free point stands
  the FROZEN direction, the last anchor's side — kept while the endpoint
  stands off the blocks; the re-connection to an edge takes the edge's
  side over it — or legacy plain refs keep the box-based mid-edge anchor).
  Plus `points?` (straight waypoints or legacy orthogonal bends), `sectors?` (fixed orthogonal segments), the label, `variant?` (`straight` default /
  `orthogonal` / `curved` — pure rendering data, the endpoints stay the
  block refs), the style attrs (`label?` (removed = the empty string),
  `strokeColor?` (a hex — data, not theme; the arrowheads follow it),
  `strokeWidth?` 1–4, `strokeStyle?` (`solid | dash | dot` — the `dot`
  data renders dotted but stands no pick), `arrowHead?` (absent = "arrow"),
  `arrowStart?` (absent = no start marker; the START end's own figure; the legacy boolean form reads leniently)).
- `frame` — a childless block with two forms. A surface child marks a
  canvas region and participates in the surface's z-order (`FrameBlock`).
  It accepts an optional `title` and forbids `frameId`. A root child
  shows an inline view of a canvas frame (`FramePageBlock`). It requires
  a non-empty `frameId` weak reference and forbids `title`.
- `canvas-text` — runs + `fontSize?`/`fontFamily?`/`textAlign?`.
- `group` (the flat marker) — the container: the
  `members` are weak refs to the surface's SIBLING blocks (a dangling
  member stands the lenient read: skipped, not rewritten); the group
  carries its OWN geometry (a free box, independent of the members) + the
  optional `title` (absent or empty = no title). Moving the group moves
  the box and the members by one delta in one transaction; the press
  target is the border's wide hit band + the title chip (the interior is
  pointer-transparent — the members stand z-above and clickable).
  The group's resting ring stands the FRAME's own — the one
  `--docblocks-canvas-group-border-color` muted line at the
  `--docblocks-canvas-group-border-width` (2 px), so a container's box
  reads over brightly stroked figures at a low zoom (rendering
  only — the data carries no stroke on the containers).
  `makeGroup` (≥2 items, same surface, no connectors/groups) and
  `dissolveGroup` stand in `canvas/insert.ts`. The explicit grouping
  normalizes the membership: the members leave their earlier groups in
  the same transaction (a figure stands in one container at a time — the
  automatic membership's parity); a group left without members stands (an
  empty container is a legal marker).

**Hit model** (`canvas/canvas-view/hit-stack.ts`): the press
resolves from the geometry, never from the DOM's paint order. `pressHitAt`
answers the plain click (the shape / canvas-text box, an explicitly
transparent figure's outline band — `shape-outline.ts` builds the variant's
path, `shape-contour.ts` flattens it — the container / frame border band, the
connector's stroke band along the resolved route); `hitStackAt` answers the
drill-down (the paint order with a member lifted above every container that
lists it, the mutual membership guarded). The tolerance is screen px
(`HIT_TOL_PX / zoom`). The drill-down's session (`canvas-session-press-hit.ts`,
`viewport-store` `cycle` / `cycleIndicator`) steps the stack over Alt and over
a plain repeat click (the step applies on a release without a drag), the
`i / N` chip (`CanvasCycleIndicator.tsx`) marks it, and the Escape drills up
(`canvas-parent.ts`) after cancelling the active states
(`canvas-keys-escape.ts`). The created / pasted figures' auto-membership
stands in `canvas/membership.ts` (the centre in the top-most container, one
transaction with the insert; the paste's candidates are the fragment's
top-level figures — `canvas/clipboard/paste.ts`). The `group` / `frame` title
chips stand in the screen layer (`canvas-view/CanvasTitleChips.tsx`): the
occlusion-free seat over the block's live box, screen-fixed at any zoom.
The MARQUEE (`canvas-session-release.ts`) stands the same zones: a
container / frame is swept by its border band only (a rubber band drawn in
the interior takes the figures it crosses — the box's whole rect always
intersects, so the box's rect is not the test), and a container whose
members stand in the swept set yields to them. The container's
empty-interior press keeps its own stand (the select + the move session —
the group's drag unit), so a marquee is drawn from the canvas or through
the group's border.

**Connectors** (the math in `canvas/geometry/utils/connector.ts,
the sessions in `canvas/canvas-view/use-canvas-sessions.ts`):

- The endpoint stand: (a) a block ref with an optional `port` (the
  edge-midpoint anchor), (b) a plain block ref (the legacy sticky edge
  anchor — the box's edge toward the other endpoint, recomputed per render
  from the live geometry — the moved block re-anchors its lines), (c) a
  FREE point (canvas px, the world space).
- The draw: the two-click pick (block → block) and the press-drag draw
  (a press on an item stands the block stand, on the empty canvas the free
  stand; the release over an item commits the block end, on the empty
  canvas the free end; a sub-threshold press-release cancels). The free
  stands convert to the surface's local space at the commit; the surface
  is the second block's (the first's when the second is free, the first
  surface when both stand free).
- The edge snap: a press / release / handle-drop
  within 12 canvas px of a shape's EDGE stands the edge ref — the
  projected `portT` snaps to 10-world-pixel intervals along the side; the
  central port is the preferred candidate within its stick radius, then
  snaps to the same grid. The live snap: while the snap stands the line's end
  stands at the snapped EDGE point (not the raw cursor), a green Link
  badge stands beside the snapped point (the point + the outward normal's
  offset), and the snapped port dot stands the connect green (pure view
  state; the four port dots stand while the connector tool is active or an
  endpoint drag is in flight).
- The selected line stands TWO draggable endpoint handles: the drag
  re-draws the line live (the lines follow the moved/resized items
  MID-DRAG — the previews stand the endpoint resolution, one number, no
  release jump), the release commits (the port snap, else the free point;
  one `updateBlock`, one wire update; the release on the endpoint's OWN
  anchor port detaches to the free point — the no-op re-anchor; the same
  block's OTHER ports stand the re-anchor in one continuous drag).
- The orthogonal variant: the anchored endpoint stands a 20-px STUB along
  its OUTWARD normal (the line leaves/enters the edge at a right angle —
  a side-arriving line runs parallel to the edge at that offset OUTSIDE the
  block and turns into the port vertically; the free point stands no stub).
  The stub clears the endpoint's arrowhead (11 px drawn back from the tip)
  so a route that turns right at the figure still reads as leaving the
  arrow's base centre. The AVOIDANCE: the route is the SHORTEST CLEAR
  candidate over the pool (the single-bend candidates — the default elbow,
  the L-shapes, the span and the obstacle detours — + the two-bend-line U's;
  the selection order (length, bends): the shorter wins, the
  equal-length stand the straighter one (fewer direction changes), the list order breaks only the full tie)
  around the surface's sibling boxes — the line never crosses a figure
  when a clear route stands; an unrelated obstacle's far edge cannot beat
  a near detour (a clear obstacle-free scene stands the default elbow
  byte-for-byte). The default elbow stands as the best effort when none is
  clear (the obstacle set = the non-connector siblings' boxes incl. the
  endpoints' own, minus the containers' (the group's) box — the enclosing
  container stands no obstacle, the members are the obstacles; the
  straight / curved variants stand as-is). The legacy look is preserved:
  a line with both endpoints plain refs draws the box-based path
  (the mid-edge elbow) byte-for-byte — except while one of its endpoints
  is in a drag.
- The WAYPOINTS (the bend points) stand the STRAIGHT line only:
  the toolbar's action adds a point at the middle of the route (the
  resolved endpoints + the stored points' polyline —
  `addConnectorWaypoint`), the dot's press opens a drag session
  (`viewport/session-waypoint.ts` — the line redraws through the preview
  point, the release commits the 2-decimal position in one `updateBlock`),
  and the dot's double-click removes the point (an empty route drops the
  `points` attr — the line re-derives from the endpoints). The dots stand
  in the screen chrome (`canvas-view/CanvasWaypointHandles.tsx`); the
  drag's pointer capture retargets the double-click to the canvas
  container, so the removal stands in the content's double-click handler
  (`canvas-session-dblclick.ts`, the point's element is the read). The
  variant switch to the orthogonal / curved type DROPS the stored bends in
  the same transaction.
- The SEGMENT editing (the orthogonal line, the drawio parity): a press on a straight run of the selected route — the run
  nearest the point within the stroke band, the port attachment runs
  excluded (`canvas/connector-segment.ts`'s `nearestSegmentOf`) — opens the
  segment drag (`viewport/session-segment.ts`): the run moves PARALLEL to
  itself in 10-canvas-px steps (a run touching a port stub keeps the stub's
  point and gains a jog vertex instead), the line redraws live through the
  `segmentDrag` session slice. On release the editor stores the fixed runs in `sectors` and removes
  legacy `points` in the same transaction. Each sector fixes a horizontal or vertical line;
  its ends can slide as the router reconnects the unfixed parts around obstacles. If no
  sectors remain, the whole route is automatic.
- The line's chrome: the 12-px hit path (the line's click is its
  selection — the data emphasis stands, the line takes no move/resize
  handles; the marquee stands the shapes only); the selected line stands
  the selected-stroke token; the variant + style toolbar (the three line
  types, the color palette/hex, the width 1–4 selector, the stroke style,
  the arrowhead figures at each end — the start first, then the end; one
  `updateBlock` per apply; the data color/width/figure stand on the line,
  the selection's cyan emphasis stands over the data color); the LABEL's
  inline edit (the line's double-click opens the input at the line's
  midpoint in the WORLD's space — it scales with the zoom — the blur/
  Enter/Escape commit one `updateBlock`; the empty commit stands the
  removed state — the attr stands the empty string; a no-op commit stands
  nothing). The label stands the shared HTML CHIP at the line's midpoint
  (the chip stands ALWAYS, not only in the edit, in both the canvas view
  and the page view's inert surface; NOT an SVG text — a rounded box of
  the theme's own opaque background over the 1px frame of the line's own
  color; the display chip is pointer-transparent — the line's hit path
  keeps the click/double-click; `ConnectorLabelChip`). Delete/Backspace
  removes a selected line (it is a surface child).

**The floating toolbars' placement** (`canvas-view/CanvasToolbarAnchor.tsx`,
`toolbar-placement.ts`): the box-anchored toolbars (the shape's,
the canvas-text's, the container's) stand above the box's top edge while the
toolbar's measured height fits inside the canvas's visible area; near the
canvas's top edge they flip BELOW the box (a toolbar pushed out of the canvas
lands under the consumer's header and takes no press) and clamp inside the
canvas's width and vertical band. The toolbars render unpositioned — the
anchor owns the placement (the first frame stands the legacy above-the-box
stand until the toolbars' size is measured, before the paint).

**The canvas viewport** (`packages/react-ui/src/canvas/viewport/`):

- The raster-grid snap: the world's transform carries a
  sub-device-pixel compensation so the container's centre (the
  `transform-origin`) lands on a whole device pixel — an odd container size,
  a fractional `devicePixelRatio`, or the two-decimal pan a wheel zoom
  leaves otherwise stands every stroke on a half pixel and the antialiased
  edges read as a scaled raster at a high zoom (`canvas-view/world-snap.ts` + `useDevicePixelRatio`). The shift is under one device px: the pan keeps
  its meaning and nothing is written to the doc.
- The zoom/pan transform (`screen = zoom * canvas + pan`, the origin the
  container's center): 25%–400% in 10% steps — the stops grid: the 10%
  multiples + the 25% floor. The wheel gesture: the pointer (default) mode PANS the canvas (1:1 screen px,
  zoom-blind, the content standing OPPOSITE to the wheel's delta; the
  shift stands the horizontal axis), the hand mode and the active tools
  keep the 25%-step zoom at the cursor (the point under the pointer stands
  fixed; the delta accumulates to the threshold), and the pinch
  (ctrl/cmd) zooms everywhere — the CONTINUOUS stand (the zoom scales by
  the exponential of the delta, no step threshold). The native non-passive
  listener CONSUMES every wheel on every path (the zero-delta no-op
  included — the page / the enclosing container never scrolls from a
  canvas wheel; the listener subscribes once on mount over a ref —
  re-adding it per pan/zoom change would tear the wheel's own events).
  The M key stands the select mode.
- The bottom dock (`CanvasDock` — the mode's button, the shapes' single
  button + the horizontal shapes menu, the text/frame/connector/pen
  tools), the marquee selection, the drag-to-size shape placement (the
  marquee gesture; a click stands the default-size place — `TOOL_SIZES`),
  and the zoom controls (fit / zoom-out / current / zoom-in / reset) —
  all per-editor view state (the `useCanvasViewport` hook; the state
  resets on the canvas view's unmount — the view-mode switch).
- The viewport's browser persistence: the per-document zoom / pan in
  `localStorage` (the versioned map key `docblocks.canvas-viewport.v1`,
  the zoom clamped to the bounds on read, a 300 ms trailing debounce over
  the write) — pure view state; a non-browser / corrupted storage stands
  the read's null (the fit's fallback) and the write's no-op. The fit's
  stand: the content's union box (the page miniature + the surface items
  - the connector's free points) centered at the smallest zoom that fits
    both axes — the empty canvas stands the no-op.
- The page miniature: the document's page rendered as a vertical
  rectangle of page proportions (the root's page children — the
  non-surface children, in reading order — at `root.geometry`, the center
  anchor, the default page size). The surface container itself has no
  canvas box here: the canvas view IS the surface (the root-level
  surfaces' elements stand on the same canvas, the shared origin the
  canvas center). The two-click contract: the first press over the page's
  content selects the card (the move session — the press stands no caret),
  the second press (the card selected) keeps the caret; a double-click
  over the card's blank body stands no selection; the page miniature stands no rotation (the rotation
  affordance is fully removed; a legacy `rotation` value
  reads lenient — rendered unrotated, the strict validator flags it, the
  `setGeometry` patch rejects the key).

**Canvas sessions** (`canvas/canvas-view/use-canvas-sessions.ts`, the
commands in `packages/react-ui/src/canvas/`):

- the item/group move (the preview in view state — one `setGeometry` per
  item on release in one transact; a geometry-less element moves into a
  fresh complete geometry; the container stands the unit — the members
  ride the one delta; the move's drop indicators — the green "drop-in" /
  the red "member leaving" — stand over the in-flight session, the
  membership commit stands in the move's one transact);
- the 8-handle resize (the center-anchor box, the 20 px floor, the
  shift-corner aspect lock; the container's resize additionally clamps
  each edge at the members' union box — the shrink goes up to a figure,
  the grow is unlimited, a member already outside the edge stands no
  forced grow; the preview = the commit — the shape's figure + text
  overlay redraw box-proportional in real time, so the release stands no
  jump);
- the arrow-key nudge (10 world px per press, Shift ×5 — a REAL move, not
  a preview: one `setGeometry` per item in one transact; the move
  session's target contract stands — the connector carries no box, never
  a target; the container stands the unit);
- the fit command (the `fitView` stand over the content's union box);
- the connector draw / the endpoint sessions (above); the shape /
  connector / canvas-text copy-paste (`canvas/clipboard.ts` — the deep
  copy is the view state per editor, the store's `canvasClipboard` slice,
  no wire; the paste moves the copy's union center toward the pointer by a
  grid-aligned delta, remaps
  the ids — the container's membership and the connector's endpoints: the
  internal refs stand the copy's ids, the external ones stand the free
  points at the offset position with the frozen side; waypoints and sectors
  translate with the copied items; the frame is
  excluded from the copy; ONE transact — the paste's Ctrl/Cmd+Z drops the
  whole copy);
- no canvas drag session (the move/resize/endpoint) stands a native text
  selection (the press is prevented — the compatibility mousedown's
  default stands no caret / the selection; the world layer's
  `user-select: none` backstops it); the focus parks on the canvas
  container. The keyboard focus over the items (`kbFocusId` — the arrows
  move it over the selection's absence, Enter selects it; the dashed
  outline over the selection's solid one) is view state. The draw /
  endpoint sessions stand off the release TARGET (a release outside the
  canvas view stands no commit — the move/resize sessions' contract).

**The canvas z-order**: the
canvas elements (`shape`/`connector`/`canvas-text`/`group`/`frame` — the
`CANVAS_ZORDER_TYPES`) carry the explicit dense `zIndex` (1..N over the
surface's canvas elements; 1 = bottom; the page blocks stand no index —
the `frame` is a first-class z-order element over the surface, the page-
frame block's stand). The children array is the storage, the index is the
paint's MIRROR: the paint order = the children DOM order. All mutation
paths keep the invariant dense in one transact: `insertBlock` (max + 1),
`moveBlock` / `removeBlock` (the re-densify of the affected surface),
`changeBlockType` (the leave — the attr falls out — and the enter — the
index at the array position — reconcile in the same transact), and
`doc.setZOrder(id, "forward"|"back"|"toFront"|"toBack")` (the step = the
adjacent swap; the front/back = the dense recalculation; an edge action is
a no-op that writes nothing). The READ path derives the index
(`derivedZIndex`, over the converged children order — dedupe
first-occurrence, the phantom filter) so the snapshot always reflects the
true order; the strict validator stands all-or-nothing (a surface either
has no indices — the legacy form — or every canvas element has a dense
unique one). The arrange UI: the three-dots menu on the shape/connector
toolbars (`ZOrderMenu` — bring forward / bring to front / send backward /
send to back; the edge states stand disabled). The RENDER interleaves the
line with the figures: each connector renders its own 1×1 overflow-visible
SVG INSIDE its canvas-item wrapper, so a reorder moves the real line
over/under the figures; the shared arrowhead markers stand in a hidden
per-surface SVG (`ConnectorArrowDefs`). The move/resize/endpoint-drag
previews reach the per-line renders through the context (the page view's
inert surface stands the inert session — the hit path off).

**The canvas fonts** — the self-hosted set (`canvas/text-fonts.ts`
re-exported from `fonts.ts`): the woff2 in `fonts/` (Inter, Open Sans, PT
Sans, Lora, PT Serif, JetBrains Mono), the @font-face in the shipped
stylesheet's last section, the unicode-range fetches only the used family
/ weight / subset. The `SHAPE_FONT_OPTIONS` catalog + the `SHAPE_FONT_
STACKS` map; a consumer's own loaded font is addressable by its raw name.

### DocHeader

`DocHeader` (`packages/react-ui/src/DocHeader.tsx`) — a consumer-placed
component (an export from `docblocks-react-ui`) the consumer places
OUTSIDE the editor (the app's chrome). It takes a core `Doc` directly (not
the editor context) + the controlled `view` (`EditorView`) +
`onViewChange` + the consumer's access stand (`accessLevel`, `mode`,
`onModeChange`, `publishedDoc` — the session state), and
stands the page/canvas mode switcher (left), the document mode's switcher
(the `edit` / `view` / `published` options — over the editor's stand with
the `onModeChange`'s presence; the `published` option stands disabled over
the snapshot's absence), the page avatar, and the document title. It
re-renders on the `onChange` feed's
`metaChanged` (the doc's own read — a peer's concurrent edit is not
clobbered by a stale snapshot). The displayed meta's source stands over
the effective mode: the live's meta over the `edit` / the `view` stands;
the `publishedDoc` snapshot's meta over the editor's `published` stand
(the live's meta stands off — the reader stands the published's state);
over the viewer's stand the `doc` IS the snapshot (its meta is the
published's stand). The title is inline-editable over the `edit` mode (a
click opens the edit with the caret seated at the end; the blur / the
Enter commit one `setTitle` — one undo step, one wire update — the Escape
cancels without a write; a commit of the current value stands nothing);
over the read-only stands it stands display-only. The avatar is a popover
emoji picker (a portaled standard-token surface): a pick commits
`setAvatar` (one write; the core no-ops on the standing value) and closes,
the clear option removes it — the edit stands over the `edit` mode only
(the read-only stands gate the write). The slot is its own unit
(`DocHeaderAvatar.tsx`): `renderAvatarContent` replaces the slot's content
in both states (the wrapper — the edit's button / the read-only's span —
the picker, and the accessible names stay the library's; the context
carries the standing `meta.avatar` and the `editable` stand), `hideAvatar`
removes the slot (no wrapper, no focus stop), and the absent props stand
the built-in render (the emoji / the `+` affordance). The switcher is a
`shared/ui/SegmentSelector`. The panel stands the STANDARD shadcn tokens
(not the `--docblocks-*` ones): it renders in the consumer's chrome,
outside the editor root where the `--docblocks-*` tokens are not mapped.
The `meta.avatar` field (optional; `setAvatar(null)`/`""` clears) is the
additive schema change behind it.

### Doc attributes (the document-level key→value record)

`DocMeta.attributes` — the optional document-level
`key → value` record: the consumer's own document metadata (the markdown
frontmatter's stand). The key is a non-empty string (the doc keys
`v`/`id`/`title`/`avatar`/`createdAt`/`updatedAt` and the Object.prototype
keys are reserved — `InvalidAttributeError` at every entry); the value is
`string | number | boolean | string[]`, the mention reference `{ id }`
(id-only — the display label is the consumer's resolution, never a
document field; the legacy `{ id, label }` snapshot stays readable and
validated), or the `TypedAttributeValue` wrapper (`{ type, value }` over
the `ATTRIBUTE_TYPES` enum: string / number / boolean / list / mention —
the declared value type IS the data: the consumer's type-picker's parse
contract). The strict validator + the commands reject an unsupported
value; the lenient reader keeps it as-is. The preset keys —
`description`, `tags` (string[]), `createdBy` (the id-only mention
reference — the immutable display-only creator; the `author` key is the
legacy form, still readable), `cover` (the consumer-owned file id over
the `BlobStore`), `status` (the UI-known values `draft`/`published`),
`publishedAt` (ISO 8601) — are UI/import knowledge, not schema
knowledge. The Yjs image is ONE nested `Y.Map` under `meta` (isomorphic —
one JSON field, one image; scalars as-is, `string[]` a `Y.Array`, the
typed wrapper a nested two-key map; the empty record is not written); the
concurrent-init conflict resolves whole-record LWW on the `attributes`
key (acceptable for the doc data — the same order as the meta scalars'
LWW; the doc creation in the target deployment is server-coordinated).
The commands `setAttribute` / `removeAttribute` / `renameAttribute` (one
`transact` each —
one undo step + one wire update; the no-op stand runs BEFORE the
transaction — a phantom `updatedAt` stamp otherwise). `renameAttribute`
moves the value's form (the plain / the typed wrapper) under the new key
over the read → write path (the Yjs's type move is not a supported stand —
the nested type's re-parenting breaks its integration) and keeps the
display order's position (the order's entry's replacement); the target's
reserved / the taken key stands the typed `InvalidAttributeError`. The
`meta.attributesOrder` field — the attributes'
display order: an optional permutation of the `attributes` keys, a
`Y.Array` under `meta` (absent over the empty record — the legacy stand,
the sorted record order, keeps older data reading unchanged); normalized in
`fromJSON` / the strict validator (unknown keys dropped, duplicates
first-occurrence, missing keys appended), maintained by `setAttribute`
(a new key appends) / `removeAttribute` (a removed key drops; the empty
order's field drops), and set by the `reorderAttributes(order)` command
(one `transact`; `InvalidAttributeError` over a non-permutation; the
same-order's no-op). `Change.metaChanged` counts the attribute changes (the react-ui store re-reads the
`meta` slice). The `doc.lastUpdatedAt` getter exposes the Yjs-only
`meta.updatedAt` (stamped by every local transaction; the `encode()`
snapshot preserves it, the `toJSON`/`fromJSON` cycle resets it to
`createdAt`). The markdown frontmatter import strips
the leading YAML fence BEFORE `mdToBlocks` and writes the mapped meta over
the same single transact as the body blocks (the `author` / `created_by`
frontmatter keys map to the `createdBy` id-only reference).

### The subpaths (the base entry over the required peers)

- **The motion row layer (the base entry — `framer-motion`, the required
  peer)** — the page view renders the FLAT
  page sequence with one row per block. Nesting is left padding and list
  markers are rendered labels. On large pages the editable DOM stays in
  place for native selection and navigation. At 500 visible rows, new rows
  use `Reorder.Item` gutter overlays near the viewport. Existing rows keep
  their mounted renderers. The active targets' relative order maps back to
  the full page before the subtree move. Smaller pages use `Reorder.Item` rows
  rendered through `AnimatePresence` (`sync` — the rows
  stay in the layout flow while they enter/exit); rows that mount while
  the editor is still loading stand up instantly (`initial={false}`).
  Drag-reorder: pure framer `Reorder` (the local order state, the live
  reorder, the commit on release — the handle is the only drag trigger; a
  press without movement stays the plain block selection). One drag = one
  range move of the dragged block's derived subtree (one transact, one
  undo step, one wire update; the commit is the pre-move index). The
  commit's guards (`motion/reorder/commit.ts`): a no-op drop, a stale drop
  (a remote update changed the scope mid-drag — the derived final order
  is not the current scope with the segment moved), or a landing the core
  rejects with a typed indent-jump violation issue NO command (the local
  order resyncs to the store). The seam's indent (the drop's two-variant
  rule — the row the pointer stands over, the pointer's half in the gap)
  assigns the head + the uniform delta over the followers in one
  transact. The tail seat's clamp (`clampTailSeatCrossing`) keeps the
  preview's crossing of the trailing text paragraph in sync with the
  commit's tail-contract landing. A peer that deletes the dragged row
  mid-drag unmounts it (the session releases in the render phase — the
  release does not depend on framer delivering `onDragEnd`). Framer's own
  reorder cascade on a long downward drag is accepted as the experimental
  baseline (the stale-drop guard the backstop).
- **`./mermaid`** (mermaid, the required peer — the subpath's wiring
  stands opt-in) — a diagram is NOT a block
  type: the existing `code` block with `language: "mermaid"` (zero schema
  change). `MermaidCodeRenderer` (wired per instance via
  `blockRenderers={{ code: … }}`) dispatches on the language: a mermaid
  block renders per its `mermaidMode` attr (default `"code"`; the modes
  are exclusive — `code` renders the editable code only, `preview`
  renders the diagram only; the code body stays mounted for the text
  sync), every other code block falls through to the built-in plain
  rendering. Security: `securityLevel: "strict"` +
  `suppressErrorRendering: true`. The preview follows the editor's theme
  (the `dark` class watch re-renders the diagram).
- **`./pdf`** (pdfjs-dist, the required peer — the subpath's wiring
  stands opt-in) — a PDF is NOT a block type: the
  existing `image` block whose blob resolves to the `pdf` subtype (zero
  schema change). Wired via the `pdfPreview` provider prop
  (`PdfFirstPage` over a resolved blob — the client-side first-page
  canvas). The render is best-effort: on a fetch / parse / render failure
  the preview falls back to the native iframe viewer (the document always
  stays viewable). The worker and the JBIG2 decoder resolve from the
  consumer's `pdfjs-dist` peer through the static package asset URLs
  (`pdf/pdf-worker.ts`: `new URL("pdfjs-dist/build/pdf.worker.min.mjs",
import.meta.url)` — `dist/pdf/` holds the entry's ESM + types only; an
  unreachable asset degrades the preview to the native viewer).

### The blob bridge

The document holds only consumer-owned ids: `file.fileId` for attachments
and PDF, `image.src` for inline images. `BlobStore.get(fileId)` returns
`{ blob, meta: { name, mimeType, width?, height? } }`; `upload`, `rename`,
and `subscribe` complete the store contract, with optional `remove` for GC
and the optional head's stand (`getMeta` + `downloadUrl`). The library owns
object URLs and revokes them on replacement/unmount; an image MIME stands
the store's `downloadUrl` directly as the `<img>` src instead (the browser's
own cacheable subrequest — the fetch-resolved object URL does not reuse the
native cache on WebKit). MIME drives rendering:
inline image, PDF preview/native iframe, or the generic download card. The
store's name is the display/download source of truth; rename changes storage
only (no document write or undo), and subscriptions refresh every open view.
Read-only modes hide rename and keep download. An unknown id or an in-flight
get renders the structural placeholder. The shared per-page default in-memory
store keeps uploads available to sibling editors until the page reloads.

The resolution stands in two phases (`blocks/use-blob-file.ts`): the
metadata's lookup (`getMeta`, no body transfer) runs at mount — it decides
the renderable MIME and feeds the placeholder's `aspect-ratio` from
`BlobMeta.width/height`; the bytes' fetch (`get` + the object URL) waits for
the placeholder's box to enter the viewport's preload band. The band is
tracked by `shared/hooks/use-in-view.ts` (`IntersectionObserver` with
`rootMargin` from the `--docblocks-image-preload-margin` token, 200% by
default; an element above the fold at the settled layout resolves eagerly,
and a runtime without an observer falls back to eager). The band's frame
(the observer's `root` and the above-the-fold measure) is the window by
default, or `EditorProvider.scrollContainer` when the consumer scrolls the
document inside its own overflow box — an element clipped by an inner
scroller never intersects a window-rooted observer, so the band would
degrade to the visible area. The observer waits
for the metadata's phase: the band's resolution is made on the layout the
placeholder reserves, so a long document of images resolves its first screen
only. `EditorProvider.blobLoading` (`"lazy"` default, `"eager"` opt-out,
inherited by nested providers) sets the policy; the cover stands eager by
construction. A store change re-resolves over the current band — a resolved
view never falls back to the placeholder, and outside the band the bytes are
not re-fetched. The `<img>` carries `loading="lazy"` / `decoding="async"` and
the metadata's `width`/`height` attributes (the box reserved before the
decode). An image MIME over a store that supplies `downloadUrl` skips the
bytes' phase entirely: the `<img>` src is the store's URL (the native
subrequest behind the native cache, deferred by `loading="lazy"`), the head's
`getMeta` still deciding the MIME and reserving the box. The cover stands the
same resolution through one resolver (`attributes/use-cover-image.ts`): the
banner, the row's thumbnail and the preset cells render that URL, the
intrinsic dimensions stand the browser's decode of the same URL
(`naturalWidth`/`naturalHeight`), and the tint draws it into the sample's
canvas — a cross-origin URL without CORS taints that read, so the tint falls
back to the fetched bytes' same-origin object URL.

### Presentation (presence)

The remote peers' selections travel only in ephemeral awareness (the model + rebase rules). The wire form
(`presenceSelectionOf`, core) is a caret, a range, or block ids (the
UX-only fields stay client-side). `EditorProvider` publishes the live
local selection debounced (50 ms), a null selection immediately on window
blur / page unload, and an immediate re-publish on window focus. The
overlay (`packages/react-ui/src/presence/PresenceCaretOverlay.tsx`)
renders the peers' selections as absolutely positioned boxes over the
editor root — a pure view of the presence slice: a caret draws a caret bar,
a range (cross-block included) draws its highlight boxes — one per client
rect of each chain-block segment. The per-peer hue is a deterministic
hash of the peer id; the boxes stand the structural classes (the hue from
the inline `--docblocks-presence-hue` property, the geometry from the
inline layout properties). The block lookup is a DOM query over the
editor root with `CSS.escape` on the id
(`[data-block-id="${CSS.escape(id)}"][data-slot="docblocks/block-
content"]` — the text-editable blocks measure inside the inner editable,
a non-text block falls back to the wrapper; a peer whose block is not
rendered draws nothing). The geometry recomputes on presence changes, on
the peer-referenced blocks' snapshot changes (a text shift moves the
pixels — the precise read, ref-cached), and on window resize; every
trigger also remeasures on the next frame (a store-triggered recompute can
land mid-rebuild).

### Selection

Selection is **client/view state, not document data**: not in the JSON,
not in document updates, not in the document's undo history — the one
exception: undo/redo RESTORES the local selection (the standard
undo-selection semantics). The engine side (core,
`packages/core/src/core/selection/`) is per-VIEW — a `SelectionView`
(`createSelection(doc)`): the state (`none` / `text` (the `from` point +
the nullable `to` + the engine-maintained DFS `blocks` chain + the
`reverse` drag direction) / `blocks` (the ids + the anchor)), the rebase
over the document changes of one transaction (the point rule for a delta
`{ pos, inserted, deleted }` over old offset `o`: `o - clamp(o - pos, 0,
deleted) + (o > pos ? inserted : 0)`; an insertion exactly at the caret
does not move it; a deletion covering the caret keeps it at the deletion
start; offsets clamp to the new block length; an inverted range collapses
to a caret), and the undo-caret: every captured local edit snapshots the
selection it started from (the `beforeTransaction` origin guard — local
edits + the undo/redo inverse transactions), and undo/redo overwrite the
selection with that snapshot AFTER the rebase has run (restoration wins;
a dangling snapshot — a redo of a delete re-deletes the block the caret
sat in — stands no selection, the rebase stands). Remote changes only
rebase; they never restore. A document can host several independent
views; `destroy()` releases the document subscriptions. The react-ui side
maps the DOM selection to a core `Selection` (`editing/selection-
mapping.ts`): both endpoints in one text block → the per-block text range;
endpoints in different text blocks → the cross-block range (the engine
fills the `blocks` chain on `set`); an endpoint in a non-text region
resolves to the nearest text boundary in reading order; a selection
touching no text block → the `blocks` selection over the touched blocks;
a selection inside a nested editor (a sync-embed) or outside the editor
root → `none` (the nested editor owns it); a caret in the empty-cell
activation layer → `none`; a caret anywhere inside the database grid
(cells AND the chrome) → `none` (the grid owns its own cell selection and
keys). The read-only stand maps over the same rules with the `readOnly`
option: the `view` mode's inners are non-editable, and the copy's read
counts the block-content elements as text blocks (the mapping's edit path
keeps the contenteditable requirement). The store keeps the selection in
a SEPARATE slice so caret moves never re-render blocks.

### Links (the editing surface)

The `link` mark's href stands one of four classes — the core's
`linkHrefKindOf` over the browser-normalized form: `web` (the explicit
http/https URL and the protocol-relative `//host/…` — the WHATWG resolves
it against the reader's scheme, an absolute URL, never a relative path),
`mailto:`, `tel:`, and the scheme-less `relative` path. Any other scheme
stands `null`: the writer rejects it, and the renderer degrades the run to
plain text (the lenient read keeps the data).

`editing/link/` is the editing surface: the address popover (the input's
form inference — a bare domain stands `https://`, a bare email `mailto:`,
a phone `tel:`, the protocol-relative form the explicit `https://`; the
invalid address stands the error without a write; the uniform link's
prefill; the remove's command), opened by the format toolbar's button,
mod+k over a text selection, and the context menu's Edit item. The popover's
box stands at the anchor from its first frame and its input's focus takes no
scroll (the open never moves the document — a long article keeps the
reader's position), and the close re-seats the DOM selection from
the editor's own selection (the input's focus collapses the browser
selection; the Escape stands the highlight and the copy back).
The link surface also stands:
the right-click menu over an anchor (open, copy the address, edit, remove —
the read-only modes keep the open and the copy only); and the
editor-level click-open (`editing/use-link-open.ts` + `link-open.ts`): the
contenteditable cancels the anchor's own navigation, so a plain click (no
drag — 4 px's tolerance — and no modifier) opens the href itself, the
`web` class in a new tab with `noopener,noreferrer`, the other classes in
the same tab. The anchor's render (`text/runs.tsx` / `runs-dom.ts`) stands
the same safe gate and the `data-slot="docblocks/link"` hook.

### Paste pipeline

- `text/plain` is ALWAYS parsed as Markdown (the `mdToBlocks` parser in
  `editing/markdown/`): the ATX/setext headings, the paragraphs, the
  bullet/number/task lists (nesting via the flat `indent` depth), the
  quotes, the fenced/indented code, the GFM tables, the thematic breaks —
  with the inline marks (bold, italic, strike, code,
  link) and the inline HTML tags in the SAME pass (`b`/`strong`, `i`/`em`,
  `u`, `s`/`strike`/`del`, `code`, `mark`, `a[href]` → the v1 marks,
  `<br>` → the soft line break; a line opening with a structural tag
  keeps the tags literal; any other tag drops with its content plain; the
  entities decode once after the tag scan). A standalone image line drops
  (the html paste's `img` stand: the schema's image src is an opaque blob
  key, and the payload carries no bytes to store under one); the inline
  image in the middle of a line keeps the literal text. Everything the v1 registry
  cannot express degrades to literal text — the paste never fails. The
  parsed runs pass the linkify (`editing/linkify.ts`): the bare URLs and
  the bare emails stand the link's marks (the phone's digits stand plain;
  the code's block keeps its raw text; the explicit markdown links pass
  through).
- The materialization: the parsed blocks materialize into the doc in one
  `doc.transact` (one undo step): the caret block splits (the prefix
  stands, the first block merges or converts the empty seat in place, the
  block's own tail lands in the last pasted paragraph or a trailing
  paragraph — WITH its own run structure: the tail's marks are read before
  the seat's split and re-inserted per run, so a link / bold over the text
  after the caret survives the paste in either branch), the
  code target takes the raw text (the fence syntax is its
  data), the target-ineligible blocks demote (the list/quote → paragraph,
  the table → the row-paragraphs), the indents re-base to the caret's
  level (the jump-rule clamp); a pasted GFM table lands as a native table
  whose cell texts stand in child paragraphs.
- The rich `text/html` branch (`editing/clipboard/utils/html.ts`): the
  whitelist-mapped inline elements over the runs (the cross-range seam
  keeps its block id; the indents are relative to the paste target);
  rich wins when both payloads are present. The shared mark-set equality /
  the tail-run merge stands in `editing/mark-utils.ts` (the markdown
  inline pass and the html branch both run over it). The cell paste is
  plain text only (no markdown pipeline; an HTML-only payload degrades to
  its text).

### Copy (the selection's payload)

`editing/cross-copy.ts` builds the `text/plain` + `text/html` payload of
a selection; `editor-root/copy-handler.ts`'s `onCopy` intercepts the root's copy
event
(the same-block non-mention ranges fall through to the browser's native
copy). The text range serializes the covered run segments of the reading-
order chain (a `<div>` per block; the marks' tags; a mention copies as
`@label`); the `blocks` selection serializes each selected block whole.
The table block stands as ONE piece over its covered cells — a real
`<table>` (the rows / cells in the table's own order, a cell's line
breaks as `<br>`) and the TSV over the plain flavor (the embedded breaks
collapse to a space, so the row / cell structure survives) — so a
spreadsheet's paste receives a grid instead of a column of lines; the
piece lands where the range first reaches the table, and the table's rows
/ cells / text blocks never stand as lines of their own (the coverage
stands over the table's ANCESTOR walk — a cell-to-cell range's chain
starts inside the table, the table block itself outside it). The
published stand never intercepts the copy; the `view` mode intercepts it
over the DOM-mapped selection (the read-only stand keeps no live
selection view).

### The text model (runs over a single `Y.Text`)

`content: [{ text, marks }]` in the JSON; the Yjs layout is a **single
`Y.Text`** whose character attributes are the marks (a run-array layout copies
Y.Text tails on split and corrupts text under concurrent formatting). Formatting is a pure attribute op (`format`), so
character identity survives concurrent formatting/deletion. The runs are
derived from `toDelta` at read time (each insert op is a span carrying its
marks as the character attributes) + lazy run normalization (merge
adjacent equal-mark runs, drop empty-text runs — at read/export, never
affecting correctness). The write path (`writeBlock`) passes the runs
through `applyDelta` (not a sequential insert — a plain run after a
formatted one would otherwise inherit the format); `insertText` always
passes attrs (even `{}` — a bare `insert` inherits the preceding
character's format); removing a mark is `format(..., {name: null})` (Yjs
has no `unformat`).

**Marks v1** (the `MARK_REGISTRY`): `bold`, `italic`, `strike`,
`underline`, `code` (EXCLUSIVE — a run with it carries no others; range
operations skip such runs), `link` (`href` — an unsafe scheme never
renders the raw `<a>`; the `isSafeLinkHref` gate stands the plain text),
`mention` (`{ kind: "user" | "doc", id, title?, label? }` — the first
multi-field mark; `MarkSpec.fields` carries the per-field spec; the
non-cascading weak ref — `title` is the user-set display override, the
display otherwise stands the consumer's live resolution over the id, the
legacy `label` snapshot is tolerated and ignored (the writer stands the
id-only mark), the consumer may render a "removed" state by id; rendered
as an atomic `contenteditable=false` chip), `color` (hex), `highlight` (hex; the
optional value). Text blocks also carry the optional `align` attr
(`left|center|right` — `updateBlock` never removes attrs, so `left`
restores the default). The react-ui render (`text/runs.tsx` the React
path, `text/runs-dom.ts` the imperative counterpart that (re)writes the
browser-edited contenteditable from the store runs — React never
reconciles the browser-edited subtree) stands the lenient reader
contract: unknown marks are ignored, the text stays. The trailing
line-break anchor (the `docblocks/line-anchor` zero-width
`contenteditable=false` seat) — Chromium cannot seat a caret on a final
empty line; the offset/diff/clipboard layers treat it as carrying no
logical character.

### Flat page model + the legacy normalization

A page sequence (the root's children, a table cell's mini-doc) is one
flat block list; a block's nesting is its `indent`
attr (default 0) relative to the PRECEDING block of the same sequence
(the attach parent = the last shallower predecessor — the marker/
numbering/nesting of the flat sequence is derived: a run = a maximal
same-kind same-indent stretch of `list-item`s; numbering continues after
a nested sublist; the marker cycles per `indent % 3`). The four text types
(`paragraph`/`heading`/`callout`/`code`) + `quote` are structurally
childless since the flat page model: page-content nesting is
the `indent` attr on the flat sequence. The legacy nested shape stays
readable as v1, and `flattenDoc` (the schema layer, run by `fromJSON` /
`loadDoc`) normalizes it EAGERLY: the legacy `children` of the remodeled
page types are inlined into the PARENT sequence in reading order (depth-
first, the block before its subtree), the nesting depth becomes the
`indent` attr (a child's indent = the parent's final indent + 1), the
indent-jump violations clamp (the lenient-reader posture). Pure JSON →
JSON, idempotent and byte-stable on flat input — a live document is
always flat, and `toJSON` never carries legacy children.

### The block registry (v1 + v2)

`BLOCK_REGISTRY` (`packages/core/src/schema/registry.ts`, the specs in
`registry-specs.ts` + `canvas-registry.ts`): `root`, `paragraph`, `quote`,
`heading` (`level` 1–6), `list-item` (`bullet|number|task` + `checked`),
`callout` (`variant` info|warning|danger + the additive `color?`/`icon?`
overrides — `null`/absent = the preset per variant; `CALLOUT_ICONS` the
icon catalog), `code` (`language` / `collapsed` / `caption` /
`lineNumbers` / `wrap` / `mermaidMode` — the marks not applied),
`table`/`table-row`/`table-cell` (above), `image` (`src` = the opaque blob
key + `width?` px (absent/null = the editor's full width) + `align?` +
`caption?` (the empty string is the removed state)), `file` (`fileId` is the
consumer-owned blob identifier), `embed` (`kind`:
`iframe | github | figma | loom | html` + `src` — the `isSafeEmbedSrc`
cross-field rule over the post-patch attrs: absolute http/https only, the
`html` kind stands the `data:text/html` snippet additionally; `title`),
`sync-embed` (the `ref: { docId, blockId }`), `divider`, `database`
(above), and the six canvas types (above). Every page-sequence type
carries the optional `indent` attr (the flat page model — added
registry-driven over `PAGE_BLOCK_TYPES`). `LEAF_BLOCK_TYPES` is the
CELL-ELIGIBILITY list (not the "has no children" list). The public types
come from one source — the discriminated union generated by the registry
(`BlockAttrsPatch` etc. — `doc.insertBlock('heading', { level: 7 })` is a
type error).

### The versioning contract (data format)

The data format version is MAJOR only (currently `v: 1`; no minor in the
data — the readers do not need to know what was added, only that it is the
same major):

- `loadDoc` (the snapshot bytes) checks the `meta.v` major on the RAW
  binary BEFORE any conversion (a missing / non-numeric / unknown major
  rejects loudly — a reader of major N must never silently read N+1 data).
- The reader boundary (the `loadDoc` / `fromJSON` load) is the LENIENT
  posture (the cross-minor stand — a reader of major 1 opening a newer
  minor's v1 data): the additive unknowns (an unknown block type, an
  unknown attr, an unknown mark) are preserved as OPAQUE data (the
  `OpaqueBlock` write stands the fields as-is, with no registry gating —
  a save keeps the data the engine does not know; unknown marks pass
  through as-is), not rejected; the structural invariants and the known-
  data value checks stand. The validator is the STRICT stand (the public
  `validateDoc`, the command paths — protects the data the library owns). The
  leniency extends to CRDT race residue: a concurrent move + remove can
  converge to a re-inserted order id with no entry (the read path drops
  the dangling id), a concurrent move + move leaves duplicate ids (the
  read path deduplicates first-occurrence — the single surviving position
  is the same on every peer; the raw Yjs layer keeps them — `doc.raw` is
  the escape hatch).
- Minor within a major is additive only (new block type / mark / field =
  minor; a new REQUIRED attr on an existing type is forbidden — use a
  default, or it becomes major). A breaking change = major + a migration
  helper in `schema`. Forward-compatibility fixtures (newer minor data
  read by current code with fallbacks) are part of the test suite.

### The writer's hybrid stand

`updateBlock` validates the post-patch attrs (the current attrs + the
patch) as a whole over `validateBlockAttrs(type, merged, lenient = true,
strictKeys)` — the HYBRID posture: the unknown keys / a new enum value on
a known key stand PRESERVED (the live document's data may carry a future
minor's additive values over the live sync — the block stays editable),
but the caller's PATCH keys stand strict (the caller owns the patch — its
unknown key or invalid value is a rejection). The known attrs' value rules
(incl. the enum) stand strict either way, so the post-patch doc keeps the
writer's invariants over the keys the library owns. The same split stands the
command-level cross-field checks that run over the post-patch attrs (the
embed's `kind` × `src` safety rule, the table's `columnWidths` count
mirror, the database's post-patch columns against the existing rows + the
`tableId` mutual exclusion, the canvas block-level invariants, the
indent-jump rule + the TO-side stranding check over an outdent).

### Object safety (the `__proto__` stand)

The id-keyed dictionaries (the block map, the row map) reject the
`Object.prototype`-reserved keys outright at the input boundaries
(`RESERVED_ID_KEYS`, `isReservedId` — the doc id rejects them too). The
key-OPEN boundaries (the read's snapshot assembly, the command's merge,
the mark/attr conversions) stand the key as an OWN property over
`Object.defineProperty` (`setOwn`, `schema/object-safety.ts`) instead of
an open-ended `target[key] = value`: such a key would reassign the target's
prototype (an attacker's object whose getters run on property access)
instead of creating a data key, and the JSON export would lose the data
(the prototype is not serialized). The data survives the round trip
neutralized; the prototype stands untouched.

### Core's layout invariants

The shared Yjs skeleton must stay registered top-level types (`doc.getMap
("meta")`, `doc.getMap("blocks")`, `doc.getArray("rootOrder")`) — the
root's `children` live in the registered `rootOrder` array
(concurrent-init safety); a `new Y.Map()`/`new
Y.Array()` set as a map value is NOT shared by name (two peers that create
the same doc independently replace the whole losing map on sync).
Everything nested under a block entry is single-authored (created by the
block's author). Every non-root block carries the Yjs-layout-only
`parent` field (the block's owner — the single CRDT-resolved stand so a
concurrent move into two containers converges to one owner, not a
duplicate reference; `insert`/`move` set it, `fromJSON`/`loadDoc` derive
it from the tree — `setParents` threads it like `meta.updatedAt`: it never
reaches the JSON; `readChildren` / `removeBlock` key off it and drop
foreign-array phantoms).

### Explicit non-goals of `docblocks-core`

UI (lives in `docblocks-react-ui`), the server (any Yjs-compatible server
is the receiving side), the blob resolution (the consumer provides a
`BlobStore`), the persistence (snapshot/update storage is the consumer-
side concern), the database rows of the external form (the consumer's DB
over the bridge).

## Data & state

Document = JSON `v: 1`: `meta` (`id`, `title`, the optional `avatar` — a
short string / a few emoji, absent or empty = none; the
optional `attributes` — the doc-level key→value record; `createdAt`) + a **flat block map** (`id → block`) with explicit
order via `children: [blockId]`. JSON ↔ Yjs is isomorphic — every JSON field has
exactly one Yjs image, with the documented
exceptions:

- the root block's `children` live in the registered `rootOrder` array
  (above);
- each non-root block carries the Yjs-layout-only `parent` field (above);
- the table's `columnWidths` (positional `number[]` in the JSON) is stored
  identity-keyed (`columnId → width`, the eagerly allocated `attrs` map,
  derived at read time — an absent key stands the default width) — a
  per-key LWW op, the same shape as the canvas `zIndex` (the stored form is
  the identity map, the read form is positional); pre-map legacy bytes (the
  mapless tables) stand the top-level `tableWidths` aux map (Yjs-layout-only,
  never in the JSON); an eagerly mapped table stands the canonical map alone;
- the canvas `zIndex` is the derived dense 1..N mirror — the read path
  derives it from the (converged) `children` order (`derivedZIndex`), and
  `fromJSON`/`loadDoc` run `normalizeZOrder` (the schema layer) to re-
  derive the dense index from the children order BEFORE validation (a
  concurrent insert into one surface used to leave the mirror stale — both
  elements at 1 — and the strict validator rejected the snapshot; the
  legacy form with no `zIndex` at all is left untouched — the lenient
  reader derives the position from the children order);
- the text content: the JSON's runs over the single `Y.Text` (above);
- the database block's `rows` (row id → the single-authored cell map) +
  `rowOrder` live on the block entry, like `children`;
- the table's `columnOrder` is a single-authored `Y.Array` of the stable
  column ids (the tokens are the column ids — the structure converges on
  sync);
- the canvas `geometry` is a single-authored nested Y.Map of numbers
  (the non-numeric entries dropped on write);
- `meta.attributes` is ONE nested `Y.Map` — the
  isomorphic image of the JSON record (a scalar as-is, a `string[]` a
  `Y.Array`); the concurrent-init conflict resolves whole-record LWW on
  the `attributes` key (the same order as the meta scalars' LWW — the doc
  creation is server-coordinated);
- the Yjs-only `meta.updatedAt` (stamped on every local transaction) never
  reaches the JSON (the live read — the `doc.lastUpdatedAt` getter).

Selection / the viewport / the collapse / the canvas clipboard / the
drag order are CLIENT/VIEW state, never document data (the selection
model). No persistence inside the package —
snapshot/update storage is the consumer-side concern (the one documented
exception: the canvas viewport's per-document zoom/pan in `localStorage`,
pure view state).

## Re-render contract

The per-instance zustand store (`packages/react-ui/src/state/store.ts`) is
a PROJECTION of one core `Doc` — never the source of truth (writes go
command → Doc → `onChange` → `applyChange`). The reference-stability
contract: on each `onChange`, `applyChange` diffs only `change.blockIds`
and keeps a block's REFERENCE when its JSON is unchanged (`deepEqual`), so
a component selecting one block (`useBlock` — `hooks.ts`) re-renders only
when that block actually changed. The seed and the diff share the same
reader path (`doc.getBlock`); do not let a hook read text via
`doc.getText` (it bypasses the store and the stability guarantee —
`useText` reads the runs from the store).

The state slices (each a separate slice so an unrelated change never
re-renders its consumers): `blocks` (the map projection), `rootChildren`
(the entry-list ids — the document root's children, or the subtree entry's
derived segment — see below), `meta` (replaced on a `metaChanged` — the
title, the avatar, or the attributes), `changeStamp` (bumped on EVERY
change emission — the doc-attributes panel's `lastUpdatedAt` row stands
live over the block-only changes), `seqStamp`,
`selection`, `collapsedIds`, `presence`, `canvasClipboard`.

- **The sequence-structure stamp (`seqStamp`)** — bumped only on a
  sequence-structure change (a `rootChildren` change, or a sequence block
  in the entry sequence whose `type`, `indent`, or `list` kind moved — the
  derivation's structure inputs; the `type` stands the page's surface-
  filter membership over `usePageSequence`, a text/mark change stands
  nothing, the row's own subscription re-renders it). The page view's row
  derivation (the `usePageSequence` hook — the page path: the flat
  derivation's interning, the collapsed rows, the read-only empty chain's
  collapse) keys on it (with `rootChildren`), so a character re-renders
  only the edited row (the row list and the rows' framer fibers stand).
- **The subtree entry's `rootChildren`** — for a `rootBlockId` entry the
  entry list is the derived SEGMENT (the entry root and its deeper
  followers). The derivation runs over the store's own blocks map (no doc
  snapshot per change) and re-derives ONLY when the change can AFFECT it
  (the invalidation rule: the entry root itself — its indent moves the end
  boundary, its type flips the sequence-container check, its removal
  dangles it; the sequence container — its children array is the
  sequence; a block currently inside the segment; the terminator after
  the segment — the first sequence block with `indent` <= the entry root's
  own; a stale segment re-derives outright). A text/mark change of an
  unaffected block keeps the segment standing: no derivation, no doc read.
- **The flat sequence** (`blocks/flat.ts`) — the sequence derivation is
  keyed on the STRUCTURE DIGEST, not the whole blocks map:
  `flatStructureKey(ids, blocks)` — a primitive key over the ids (the
  indents + the list kinds — the derivation's only inputs). A text-only
  change stands no re-derivation (the O(n) derivation would stand over
  every keystroke otherwise); an indent / a list-kind change stands the
  derivation's own re-render only. The derivation is pure (ids + the
  store's block map) and INTERNS the node objects: a node is reused across
  derivations while its indent, run position, kind, and children are
  unchanged (compared against the previous derivation's byId). The render
  memo (`BlockNodeView` / `FlatBlockView` in `blocks/BlockView.tsx`) is
  keyed on the NODE's identity — an interned node means the block (and its
  nested content) re-renders only through its own store subscription; a
  change to a sibling's text never re-renders it.
- **The motion view's memo boundary** — `RowList` (`motion/RowList.tsx`)
  owns the `Reorder.Group` + the flat rows (the `AnimatePresence`
  `sync`): a text-only change re-renders nothing there (the rows' props
  stand), so the framer `ReorderContext` value (collected per Group
  render, its fresh closures un-memoizable by the consumer) does not
  propagate into the rows on parent churn.
- **The canvas view** (`canvas/canvas-view/CanvasView.tsx`) — the
  viewport (zoom / pan / mode / the tool / the sessions) is a PER-VIEW
  ZUSTAND STORE (`canvas/viewport/viewport-store.ts`, created by the
  `useCanvasViewport` hook — pure view state, outside the doc store): the
  view body subscribes to the WHOLE state (a re-render is a shallow JSX
  evaluation — the memoized children bail), the heavy children (the items,
  the connector's lines, the ports' dots, the label chips) subscribe to
  their OWN narrow slices (a session's pointermove re-renders only the
  items / lines it touches). The canvas chrome subscribes to the doc
  store's `chromeStamp`: the store bumps it over an added / removed block
  or a changed block whose chrome fields (the type / the geometry / the
  attrs / the children) moved — a content-only change (a keystroke in a
  figure's text) stands no bump. The chrome's components (the toolbars,
  the handles, the previews) stand over the blocks map memoized on the
  stamp (the stale map holds the unchanged blocks' own references): a
  content-only change re-renders nothing.
  The per-item `CanvasItem` is memoized over its own props (a wide blocks
  read stands the POINT boolean subscription — the connector's
  endpoint-missing read re-renders the item only when its resolution
  flips; a non-connector stands the stable false), so a move/resize
  session's pointermoves re-render only the dragged item. The canvas wheel
  native listener subscribes ONCE on mount (the viewport's latest state
  stands a ref — re-running the subscription on every pan/zoom change
  tore and re-added the listener on the wheel's own events).
- **The presence overlay** — the peer-referenced blocks' snapshots stand
  the PRECISE read (the store's reference stability + the ref-cached
  selector keep the derived map's reference stable over the unchanged
  peers; without peers the wide read stands a stable sentinel — a doc
  change with zero peers re-renders nothing).
- **DocHeader** — its own `useState` + the `onChange` feed's `metaChanged`
  (the doc's own read — not the store; the header lives outside the
  provider).
- **The doc-attributes panel** — over the page column (above the rows,
  collapsed by default — the session state, never the doc data): it
  selects the store's `meta` + `changeStamp` (the `metaChanged`'s
  replacement + every emission — the read-only `lastUpdatedAt` row stays
  live over the block-only changes); the preset/custom rows read the
  `meta.attributes` snapshot, the writes go the
  `setAttribute`/`removeAttribute`'s single transact. The rows share the
  uniform font size / the value column's alignment stand (the label
  column is the fixed width); the dates stand the panel's locale's
  medium date (the date only — no time, the consumer's `<html lang>` /
  the controlled `locale` over the `Intl.DateTimeFormat`); the id stands
  the monospace. The consumer's `renderAttribute` replaces a row's value
  zone over its key (the label column stays the panel's; the `null` /
  the absent stands the built-in); the consumer's `attributeTypePicker`
  replaces the built-in type picker over the custom-attribute add's
  popover (the type state + the initial-form's commit stay the panel's —
  the picker only selects). The custom-attribute add's entry stands over
  the list's tail (the button opens the popover — the built-in's type's
  pick over the one-line's sliding-pill's stand (the `SegmentSelector` —
  the document view's selector's parity + the light bounce's animation),
  the name's input over the `Name`'s placeholder (not the key's stand),
  the commit's button over the input's right (the disabled over the empty
  name's stand)). The status's row stands display-only over every mode —
  the consumer's own data (the consumer passes the published's state over
  its own write / the `renderAttribute`; the panel's editor / the remove
  stand absent). The custom value's edit runs over the row's zone: the
  string (plain or the typed stand), the number, and the mention reference
  run the inline input (the typed form's write-back — the type stays kept;
  the invalid number's commit stands the no-write over the old value; the
  uniform `Value`'s placeholder); the boolean runs the project's `Checkbox` (the checked's
  toggle — one write over the value's form: the plain's plain stand, the
  typed's typed stand; the read-only's disabled stand); the list runs the
  vertical's line editor (the default stand — each item over its own line:
  the line's input + the ×'s removal, the new line's input over the stack's
  tail (the Enter / the blur's add, the empty's Backspace's last line's
  removal); every discrete change commits the whole list over the value's
  form — the plain's `string[]`'s plain stand, the typed's typed stand; the
  read-only's stacked display over the lines). The list row's key + the
  remove button stand opposite the FIRST line over the stack (the row's
  center stand dropped). The row's value zone centers
  its content vertically (the inherited page's `line-height` stands no
  oversized's line box over the short content's stand), and the single
  value's rows stand the uniform height (the row's `min-h` — the checkbox's
  row's shorter stand dropped). The custom key's rename runs over the key's
  column (the click's entry over the custom rows only — the preset / the
  system rows are the fixed vocabulary's stand, the read-only's no-entry
  stand): the inline input (the select-all's mount stand — the key's
  replace), the Enter / the blur's commit over the `renameAttribute`, the
  Escape's cancel, the empty's / the same key's cancel (the no-write's
  stand), and the invalid target's (the reserved / the taken key) open stand
  over the input's `aria-invalid`'s destructive frame (the re-type's stand).

The playground's dev-only `useBlockLabels` harness writes its attributes
only on a value change (a no-op re-stamp is a per-block DOM mutation per
doc change).
