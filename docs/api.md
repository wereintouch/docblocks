# Core API

This document describes the public API of `docblocks-core`, the headless
CRDT document engine: the API layers, the `Doc` command surface, the
CRDT-level power-user API, the transport layer (`SyncProvider` and
`WsSyncProvider`), the attach/bootstrap contract, the API stability
rules, and the explicit non-goals.

## 1. API layers

```
┌─ App (consumer editor) ─────────────────────────────────────────┐
│  doc.insertBlock('code', { language: 'ts' })      ← SEMANTIC    │
│  const text = doc.getText('b02')                                │
├─────────────────────────────────────────────────────────────────┤
│ core: Doc = Y.Doc + commands + transactions + undo              │
│  doc.encodeUpdate() / doc.applyUpdate(bytes)   ← CRDT LEVEL     │
├─────────────────────────────────────────────────────────────────┤
│ sync: SyncProvider (interface) + WsSyncProvider                 │
│  provider.sendUpdate(bytes) / onUpdate(cb)     ← TRANSPORT      │
└─────────────────────────────────────────────────────────────────┘
```

- **Semantic API** — the primary level: the application never talks to
  Yjs directly; core commands are translated into `Y.Doc` mutations
  inside transactions. It is the only path for normal editing.
- **CRDT level** (`encode` / `encodeUpdate` / `applyUpdate`) — the
  public "power-user" API: needed by sync layers, server-side tooling,
  and power users.
- **Transport** — `SyncProvider` + `WsSyncProvider`; ordinary code does
  not touch it.
- Central invariant: every command and `doc.transact` is **one undo
  step + one wire update** (see the batching criterion below).
- `doc.raw: Y.Doc` — an explicit escape hatch, **not** part of the
  stability contract.

## 2. `core` — `Doc` and commands

The full list of `Doc` class methods is the code itself
(`packages/core/src/core/doc/doc.ts`); the full public export is the
`packages/core/src/index.ts` entry.

### 2.1. Lifecycle and identity

```ts
createDoc(options?: CreateDocOptions): Doc
// options: { id?, title?, attributes?, createdAt?, generateId? } — all optional
// (the id defaults to crypto.randomUUID; the generator is injectable
// via generateId). The initial state is only the root block
// (an empty page); the root id equals the document id.
// An empty or reserved id, or a createdAt that is not an ISO 8601
// date-time, throws InvalidOperationError before the document is created.
// attributes — the initial doc-attributes record (value format below;
// a reserved key → InvalidAttributeError).

openDoc(options: OpenDocOptions): Doc
// options: { id, generateId? } — opening an EXISTING document.
// Its state lives on the server, so the CRDT is never written locally
// (no meta, no root block): an empty Y.Doc, and attach does not send
// a bootstrap for such a doc (§4.3) — opening an unchanged document
// creates no phantom version. Until the first sync, reads are empty
// and doc.meta.id returns the opened id as a JS-side stand (a
// WeakMap projection of the layout layer, NOT document data; the CRDT
// meta.id overrides it after the first merge). Layout and meta are
// state: until it arrives, any local write is rejected with a typed
// error (InvalidOperationError — guarded in the local transaction path
// and in insertBlock's default-parent resolution), so only the arrived
// state writes. Id-convention edge: the opened id is the root block id
// (as in createDoc) — if the server brings a different meta.id, the
// CRDT wins (a consumer-side bug).

loadDoc(bytes: Uint8Array, updates?: readonly Uint8Array[]): Doc
// The first argument is a FULL snapshot, never a diff. For an archived
// base plus its complete update log, pass loadDoc(base, updates) to
// replay the log before structural normalization. In particular, legacy
// writers could insert into child sequences that no longer exist in
// the flat layout. A log with missing dependencies is rejected.
// Once migrated, use applyUpdate for ongoing edits to the flat layout.
// An unknown/missing major (meta.v) is checked on the raw binary
// BEFORE interpretation → InvalidSnapshotError.
// The legacy nested shape is normalized to flat (flattenDoc) at load;
// an already normalized snapshot needs no repair. Binary normalization
// preserves the identities of existing blocks and their text.

fromJSON(json: DocJSON): Doc
// Imports content with fresh CRDT identities; it does not restore a replica.
// Import once, then use loadDoc(imported.encode()) for a local replica,
// or openDoc + attach to receive the shared state over sync. Independent
// imports of the same JSON can converge without retaining both peers' edits.
// Lenient reader boundary: additive v1 unknowns (unknown type/attr/
// mark) are preserved as opaque data, not rejected. The z-order mirror
// is re-derived (normalizeZOrder) before validation. The strict
// validator is a separate validateDoc call.

doc.raw: Y.Doc        // escape hatch — NOT guaranteed
doc.meta: DocMeta     // { v: 1; id; title; avatar?; attributes?; createdAt } — live read
doc.lastUpdatedAt: string | null
// live read of the Yjs-only `meta.updatedAt` (ISO 8601; stamped by
// every local transaction). Not part of toJSON; the encode() snapshot
// preserves it, the toJSON/fromJSON cycle resets it to createdAt.
// null only before the first meta write (createDoc/fromJSON set it).
```

### 2.2. Reads (snapshots)

Synchronous; they return plain objects per the schema, never Yjs types
(see §4.2). Mutating a returned object does nothing.

```ts
doc.getBlock(id: string): Block | null
doc.getChildren(id: string): string[]      // [] for non-containers and missing ids
doc.getRuns(blockId: string): TextRun[]    // normalized runs; [] for non-text
doc.getText(blockId: string): string       // flattened across runs
doc.getTextLength(blockId: string): number // the offset bound of text commands
```

### 2.3. Block commands

```ts
doc.insertBlock<T extends BlockType>(
  type: T,
  attrs: AttrsFor<T>,                    // required for types with attrs
  at?: { parent?: string; after?: string; id?: string }
): string
// parent defaults to root (id = doc id). `at.id` is an explicit id
// (idempotent write: a concurrent insert of the same id converges to
// one block). For `table`, attrs.cols is a creation hint (the initial
// column count, seeding columnOrder) — it is not stored.
doc.updateBlock(id: string, patch: BlockAttrsPatch): void
// sets/overwrites the listed attrs; attrs are NEVER removed by this
// command (align: "left" restores the default). An empty patch is a no-op.
// A table-cell `colspan` / `rowspan` patch is admitted only when the
// projected table grid (the table's current cells with the post-patch
// span) stays valid: a span that would clamp (a run past the table's edge
// or onto an occupied coordinate), collide (two cells in one column) or
// overflow a row rejects with InvalidAttrsError before any write.
doc.removeBlockAttr(id: string, key: string): void
// the only path to delete an attr; no-op when absent; a required attr
// is rejected (registry invariants hold after deletion, as post-patch
// checks of updateBlock). Removing a table-cell `colspan` / `rowspan`
// runs the same projected grid check over the post-removal attrs (the
// span stood back to the single-cell default — the covered coordinates
// stand free; restoring cells stands splitTableCells).
doc.moveBlock(id: string, toParent: string, toIndex: number): void
// pre-move index semantics.
doc.changeBlockType<T extends BlockType>(
  id: string, type: T, attrs?: AttrsFor<T>
): void
// Survival contract: content is not lost (a text type never becomes
// contentless and vice versa), children fit the target rule, the new
// type fits the parent, the target's required attrs are fulfilled
// (matching current attrs carry over, type-specific attrs reset).
doc.removeBlock(id: string): void         // cascades to the subtree
```

Frame commands validate the resulting attributes against the parent before writing.
A page frame requires `frameId` and forbids `title`; a frame on a surface allows `title` but forbids `frameId`.

### 2.4. Meta

```ts
doc.setTitle(text: string): void
doc.setAvatar(avatar: string | null): void   // null / "" = clear

// doc-attributes:
doc.setAttribute(key: string, value: DocAttributeValue): void
// DocAttributeValue = string | number | boolean | string[] | MentionRef ({ id } — id-only;
// legacy { id, label } is readable) | TypedAttributeValue ({ type: AttributeType, value }).
// TypedAttributeValue is a typed wrapper: `{ type: "string" | "number" | "boolean" | "list" | "mention", value }` —
// the declared value type is data (the consumer's type-picker parse contract;
// ATTRIBUTE_TYPES is the exported enum).
// Sets a single value in `meta.attributes` (the record is created lazily).
// Setting the same value is a no-op stand (no write, no undo step, no
// wire update). The key must be non-empty; reserved document keys
// (v/id/title/avatar/createdAt/updatedAt) plus Object.prototype keys
// → InvalidAttributeError.
doc.removeAttribute(key: string): void
// Removes the key; an absent key is a no-op stand (same form). A
// reserved key → InvalidAttributeError (mirrors setAttribute — it
// validates the key).
doc.reorderAttributes(order: string[]): void
// Sets `meta.attributesOrder` — the display order of attributes.
// `order` must be a permutation of the `meta.attributes` keys (extra/
// foreign keys and duplicates → InvalidAttributeError); setting the
// same order is a no-op stand (one transact, like setAttribute).
doc.renameAttribute(fromKey: string, toKey: string): void
// Renames a key: moves the value (plain or typed-wrapper form, as-is)
// under the new key in one transact (one undo step, one wire update).
// The display order keeps the key's position (an entry replacement in
// `attributesOrder`). An absent source key and a rename to the same
// name are no-op stands. The target key passes the full key validation
// (reserved / prototype → InvalidAttributeError); renaming onto an
// existing key → InvalidAttributeError (entries are addressed by key —
// the rename would overwrite the target's value).
doc.meta.attributes   // Record<string, DocAttributeValue> | undefined —
// plain snapshot (keys sorted; mutating the snapshot does nothing);
// absent when the record is empty
doc.meta.attributesOrder  // string[] | undefined — display order
// (a permutation of the attributes keys; absence = the record order)
```

Each command is one `transact` = one undo step + one wire update (like
`setTitle`/`setAvatar`). `Change.metaChanged` accounts for `attributes`
and `attributesOrder` changes.

### 2.5. Database commands (inline form)

Rows are DATA, not blocks (see the `database` block contract).

```ts
doc.insertRow(databaseId: string): string
doc.setCell(databaseId: string, rowId: string, colId: string,
             value: DatabaseCellValue | undefined): void
// the value is validated against the column type (InvalidCellValueError)
doc.removeRow(databaseId: string, rowId: string): void
doc.moveRow(databaseId: string, rowId: string, toIndex: number): void
// Pre-move index: a destination that leaves the order unchanged sends
// no update and creates no undo step.

// External form (tableId ref):
doc.setDatabaseTable(databaseId: string, tableId: string): void
// Switches the block to the external form: the inline rows and schema
// LEAVE the document (the consumer migrates them to its own table
// beforehand); the block keeps tableId + the remaining attrs. One
// transaction. Re-linking an already-external block to another table
// changes only the reference.
```

**External form:** rows and schema live in the consumer's relational
table — the core row commands (`insertRow`/`setCell`/`removeRow`/
`moveRow`) on an external block throw `ExternalDatabaseError` (a
refusal, not a no-op). The bridge contract (RowWire,
snapshot/subscribe/replay, idempotent writes) is implemented in
`docblocks-react-ui`, a peer on core.

### 2.6. Table commands (rows, columns, and merged cells)

```ts
interface TableMergeRect {
  row: number;
  col: number;
  rowspan: number;
  colspan: number;
}
interface TableInput {
  rows: readonly (readonly (readonly TextRun[])[])[];
  merges?: readonly TableMergeRect[];
  indent?: number;
}
doc.insertTable(input: TableInput, at?: InsertBlockPosition): BlockId

// rows
doc.insertTableRow(tableId: string, at?: number): string
// 0 = first row, count = last; omitted = append. Cells carry no
// content blocks until edited.
doc.removeTableRow(tableId: string, rowId: string): void
// the last row removed → the table is converted in place to a paragraph
doc.moveTableRow(tableId: string, rowId: string, toIndex: number): void
doc.duplicateTableRow(tableId: string, rowId: string): string
// right/below, cells deep-copied
doc.clearTableRow(tableId: string, rowId: string): void
doc.setTableRowColor(tableId: string, rowId: string,
                     color: string | null): void   // null = clear

// columns (a column = a position in columnOrder; width is identity-keyed)
doc.insertTableColumn(tableId: string, at?: number): void
// no width entry is written: an absent identity key stands the
// default width (DEFAULT_TABLE_COLUMN_WIDTH) at read time
doc.removeTableColumn(tableId: string, index: number): void
// the last column removed → the table is converted in place to a paragraph
doc.moveTableColumn(tableId: string, fromIndex: number, toIndex: number): void
doc.duplicateTableColumn(tableId: string, index: number): void
doc.clearTableColumn(tableId: string, index: number): void
doc.setTableColumnColor(tableId: string, index: number,
                        color: string | null): void
doc.setTableColumnWidth(tableId: string, index: number, width: number): void
// >= 50; setting the same value is a zero-byte no-op

doc.mergeTableCells(tableId: string, first: TableGridPoint, second: TableGridPoint): void
doc.splitTableCells(tableId: string, row: number, col: number): void
```

`insertTable` creates a new populated table in one transaction and returns its ID;
it does not modify the layout of an existing table. `rows` is a nonempty, dense,
rectangular grid of cells, each containing an array of paragraph text runs.
`merges` describes non-overlapping rectangles by zero-based top-left coordinate
and positive integer spans. Each rectangle must fit the grid, and its covered
cells other than the anchor must contain no text. The anchor retains its runs;
covered cells are not created. Optional `indent` sets the table indent. `at`
uses `insertBlock` placement semantics, but its explicit ID must be fresh.
Input and placement are validated before any write. The new table has no stored
column widths.

A `TableGridPoint` is a zero-based `{ row, col }`. Merge takes opposite corners of a rectangle
covering at least two grid positions inside the table, with no gaps. Its top-left position must
be a cell anchor, and each merged region it touches must fit entirely inside. Only the top-left
cell keeps its content; splitting the region restores empty cells, not their previous contents.

### 2.7. Canvas (geometry / z-order)

```ts
doc.setGeometry(id: string, geometry: Partial<Geometry> | null): void
// partial merge with the existing geometry (the result must be complete
// — x/y/w/h); null removes it. An unknown patch field, invalid value or
// incomplete merge throws InvalidGeometryError without changing the block.
// Setting the same value is a no-op.
doc.setZOrder(id: string, action: "forward" | "back" | "toFront" | "toBack"): void
// reorders a surface canvas element (shape/connector/canvas-text/
// group/frame) and rewrites the dense zIndex 1..N — one transaction =
// one undo step + one wire update; a step at the edge is a no-op.
```

### 2.8. Text commands

Offsets are in the block's flattened text (`getTextLength` is the
bound). Marks are Y.Text character attributes; `MarkInput` =
`{ type: "bold" | "italic" | "strike" | "underline" | "code" } |
{ type: "link"; href } | { type: "mention"; kind: "user" | "doc"; id; title? } |
{ type: "color"; value } | { type: "highlight"; value? }` (the registry
is `MARK_REGISTRY` in schema; `mention` is the multi-field mark — the
writer sets `{ kind, id }` plus the optional `title`, the user-set display
override; the absence is the default — a re-set of the mark without
`title` removes the override, leaving the consumer's live resolution;
a legacy `label` snapshot is readable). `code` is exclusive (it replaces
the others); non-exclusive marks skip code spans.

```ts
doc.insertText(blockId: string, pos: number, text: string,
               marks?: MarkSet): void
doc.deleteText(blockId: string, from: number, to: number): void
doc.setMark(blockId: string, from: number, to: number, mark: MarkInput): void
doc.unsetMark(blockId: string, from: number, to: number, name: MarkName): void

// cross-block (TextPoint = { blockId, offset }; same-block ranges
// delegate to the single-block commands)
doc.deleteTextRange(from: TextPoint, to: TextPoint): TextPoint | null
// deletes a DFS range in one transaction; returns the caret landing
// point, null when no text remains
doc.setMarkRange(from: TextPoint, to: TextPoint, mark: MarkInput): void
// per-block segments of the range chain in one transaction
```

### 2.9. CRDT level

```ts
doc.toJSON(): DocJSON                // plain schema JSON (export normalization;
                                     // unknown-type blocks stay opaque)
doc.encode(): Uint8Array             // compact full state (snapshot)
doc.encodeUpdate(stateVector?: Uint8Array): Uint8Array  // delta
doc.applyUpdate(bytes: Uint8Array): void  // remote apply (no local origin)
```

### 2.10. Transactions and history

```ts
doc.transact(fn: () => void): void
// a batch = one Yjs update + one undo step, however many commands fn
// runs. If fn throws: the batch's changes are rolled back (undo
// inverse step) and the error propagates; on the wire the rollback is
// best-effort (a partial update may have gone out before the rollback)
// — the observable state still converges.
doc.undo(): void      // safe no-op; local edits only
doc.redo(): void      // safe no-op
doc.canUndo: boolean
doc.canRedo: boolean
```

The undo history is internal (`Y.UndoManager` is bundled inside core;
Yjs types do not leak out). Undo/redo also restores the local
selection. An explicit `doc.transact(() => {})` still writes `updatedAt`, sends an
update and creates an undo step. Skip the transaction when no edit is needed.

**Concurrent deletion:** the block remains absent after a peer's concurrent
text insertion arrives. If the removing replica receives the insertion before
calling `undo()`, the undo restores the block with that text in a single update.
This does not recover edits that first arrive after undo.

### 2.11. Reactivity

All subscriptions return `Unsubscribe = () => void` (safe to call
twice). One emission per transaction; order — `onChange` listeners
first, then per-block.

```ts
doc.onChange(fn: (change: Change) => void): Unsubscribe
// local AND remote; Change = { blockIds: string[]; metaChanged: boolean }
doc.onRemoteChange(fn: (change: Change) => void): Unsubscribe
// NON-LOCAL ORIGIN ONLY (wire applies + escaped doc.raw commits).
// Local transactions (commands, undo manager) never emit here.
// The feed sync consumers attach write-back guards to.
doc.onBlock(id: string, fn: (block: Block) => void): Unsubscribe
// a fresh snapshot when the block is in change.blockIds and still
// exists (a removed block emits nothing — removals are visible via onChange)
doc.observeText(blockId: string, fn: (text: string) => void): Unsubscribe
// on any change of the block — the current flattened text (an equal
// value is possible; a removed block reports "")
```

### 2.12. Selection view API

Selection is **client/view state, not document data**: not in JSON, not
in updates, not in the undo history (exception — the local selection
restoration on undo/redo).

```ts
createSelection(doc: Doc): SelectionView   // many independent views per doc
view.get(): Selection                      // fresh plain snapshot
view.set(selection: Selection): void
// validated against the document (InvalidSelectionError); pure
// view-state — no update, no undo step; always emits the new state
view.onChange(fn: (selection: Selection) => void): Unsubscribe
// set + rebase on document changes (local and remote) + undo/redo restore
view.destroy(): void
// idempotent; after destroy(): get() returns the last state, set()
// throws DestroyedViewError, no rebasing happens
```

`Selection` is `none` | `text { from; to? (null = caret); blocks?;
reverse? }` | `blocks { ids; anchorId }` (`TextPoint = { blockId,
offset }`). `reverse` (the drag direction) is UX-only and does not go
on the wire. The presence payload is the wire form `PresenceSelection`
(caret | range | blocks) via the public mapping `presenceSelectionOf`.

## 3. `sync` — transport

```ts
interface SyncProvider {
  connect(): Promise<void>          // lifecycle — the consumer's concern
  disconnect(): void                // idempotent
  // fire-and-forget — MUST NOT throw: the callback runs synchronously
  // inside the originating transaction, a throw rolls back the committed
  // batch (the delivery's buffer / retry stands inside the provider).
  sendUpdate(bytes: Uint8Array): void
  onUpdate(cb: (bytes: Uint8Array) => void): Unsubscribe
  // INCOMING REMOTE updates ONLY (local updates never come back).
  // Accumulated-state contract: state the provider received from the
  // wire (if any) is delivered ONCE at subscribe (a late attach
  // restores the room state via CRDT merge), then every remote update
  // as it arrives.
  getLocalStateVector(): Uint8Array
  setAwareness(state: Record<string, unknown>): void
  onAwareness(cb: (peers: PresenceState[]) => void): Unsubscribe
  // awareness is a direct application↔provider channel (attach does
  // not route it)
}

// Built-in implementation: standard y-protocols over WebSocket
// (y-websocket wire), wire-compatible with a standard y-websocket /
// pycrdt server. The library speaks the standard as-is — no
// project-specific framing; the room choice is the URL.
new WsSyncProvider(url: string, opts?: WsSyncOptions)
// opts: {
//   token?: string            // ?token= / &token= (browser WS has no headers)
//   webSocketImpl?: (url) => WsLike   // socket injection (tests)
//   maxPendingBytes?: number  // offline overflow threshold (default 4 MiB)
//   maxFrameBytes?: number    // per incoming message (default 16 MiB)
//   onInitialSync?: () => void  // first applied sync step2 on each connection
//   onFrameTooLarge?: (info: { frameBytes: number; maxFrameBytes: number }) => void
// } — client-side backpressure, NOT a security boundary.
// Class-specific (beyond the interface):
provider.destroy(): void            // terminal teardown (never use it afterwards)
provider.getPendingStats(): { pendingBytes: number; overflow: boolean }
// offline-buffer stats (the buffer is a byte count + flag, not a copy
// of the updates; the flush on open is ONE coalesced state update)

// The glue: doc ↔ provider routing, origin guard (§4.1), bootstrap (§4.3).
attach(doc: Doc, provider: SyncProvider): SyncSession
session.detach(): void
// idempotent; does NOT disconnect the provider (lifecycle is the
// application's). N independent sessions per doc — one provider per session.
```

`WsSyncProvider` contracts:

- `connect()` resolves on open + the step1 send, not on initial sync
  completion. `onInitialSync` runs once per connection after the first
  step2 reply is applied; an incremental update alone does not trigger it.
  Concurrent calls share one attempt (one socket), which rejects
  if cancelled or closed before open. There is no auto-reconnect: call
  `connect()` again to start a new step1/step2 exchange.
- An incoming message over `maxFrameBytes` is discarded before decode or
  apply. The provider closes the connection before calling the optional
  `onFrameTooLarge({ frameBytes, maxFrameBytes })`. To sync a snapshot that
  exceeds the limit, create and connect a new provider with a higher limit.
- The provider owns an internal `Y.Doc`: every received/sent update is
  applied there, so `getLocalStateVector()` is honest even without a
  connected app-doc. An incoming update is delivered to the app
  listeners first; the internal doc mirrors it only if no onUpdate
  listener threw (the state vector stays behind → the next state-vector
  exchange resends the missed bytes).
- Explicit v1 scope cuts: no reconnect backoff, periodic resync, socket
  watchdog, or acknowledgment of every edit.

**Presence.** `onAwareness` delivers a `PresenceState` per remote peer: the provider-assigned
`peerId`, `selection: PresenceSelection | null`, and `updatedAt` (Unix milliseconds).
Optional fields are `userId` and `name` for identity, `selections: string[]` for encrypted
entries, and `seq: number` to order publications from the same peer. See
[selection sharing](selection.md#presence-other-clients-selections) for visibility defaults.
The underlying y-protocols Awareness timeout is approximately 30 seconds.

The join-flow skeleton (standard y-protocols):

```
provider.connect()
  → WS connect (url + ?token=)
  → sync step1 (local state vector)
  ← sync step2 (missing state: full or diff) → doc.applyUpdate
  → update (every local doc update)
  ← update (foreign updates) → doc.applyUpdate
  ↔ awareness messages → setAwareness/onAwareness
```

## 4. Contract "invisible" mechanics

1. **Origin guard.** Every mutation carries an origin: local (commands,
   transact, undo manager) or absent (remote). Rules: local edits are
   never re-sent back; incoming updates do not retrigger mutations and
   do not clobber the local undo history. The provider's `onUpdate`
   receives remote only — the guard works transparently inside
   `attach()` (origin-based, not a flag around the apply call).
2. **Snapshots.** Reads return plain objects per the schema; Yjs types
   never leak out (except the explicit `doc.raw` and the
   `applyUpdate` input).
3. **Full-state bootstrap.** `attach` sends the full state first
   (`doc.encode()`): incremental-only updates reference client
   clocks/items the session never saw (Yjs pendingStructs → silent
   total loss). A doc with no state at all (`openDoc`) sends no
   bootstrap: there is nothing to send — the state arrives as the first
   incoming update (detection — the state-vector length before
   subscribing, so a synchronous accumulated delivery does not echo the
   server state back).
4. **Safe attach ordering.** The `onUpdate` subscription is registered
   BEFORE the bootstrap send (a synchronous provider response is never
   lost); a late attach restores the provider's state via the
   accumulated-state delivery (the `onUpdate` contract); a reattach
   after detach restores what the provider received while the doc was
   out of the loop. `attach` is correct pre-connect, mid-handshake, and
   post-handshake.
5. **Buffering before open.** `WsSyncProvider.sendUpdate` buffers while
   the socket is not open (gated on the open flag — the browser's
   `WebSocket.send` throws in the CONNECTING window); the flush on open
   is one coalesced state update.

## 5. API stability rules

- **Public surface = only the full export of
  `packages/core/src/index.ts`.** Internal: run-splitting, batching
  queues, the origin guard, the internal Yjs layout, the reactivity hub.
- **Types come from one source.** `schema` generates the discriminated
  union:

  ```ts
  type Block =
    | { type: 'heading'; attrs: { level: 1|2|3|4|5|6 } }
    | { type: 'code'; attrs: { language?: string } }
    | /* ... the full registry ... */;
  ```

  `doc.insertBlock('heading', { level: 7 })` is a type error.

- **Versioning (data format v — major only, currently 1):** additive
  within a major is a minor (new types/marks/optional attrs; a
  required attr on an existing type is forbidden); a semantic change is
  a major + a migration in `schema`. A reader of major N does not
  silently read N+1 (the major check in `loadDoc`). Within a major the
  reader is LENIENT: unknown type/attr/mark are preserved as opaque
  data; the strict `validateDoc` is the writer standard (a separate
  explicit call — it protects the data the library owns).
- **Writer path (hybrid):** `updateBlock` validates the merged attrs
  (current + patch) with the lenient posture — unknown keys of live
  data (a future minor arriving over sync) are preserved and not
  rejected; the keys the PATCH touches are strict (an unknown key / an
  enum violation of a known attr in the patch = rejection).
  `insertBlock`/`changeBlockType` are strict (creation is not live data).
- **Errors:** commands throw ONLY typed errors (the full list is the
  export surface), no silent no-ops:

  | Error                   | When                                                                                                                                                                                                                     |
  | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `DocBlocksError`        | base class                                                                                                                                                                                                               |
  | `UnknownBlockError`     | the block id does not exist                                                                                                                                                                                              |
  | `UnknownBlockTypeError` | the type is not in the registry                                                                                                                                                                                          |
  | `DetachedBlockError`    | the block is not a child of the expected parent                                                                                                                                                                          |
  | `InvalidRangeError`     | offset/index out of bounds, from > to                                                                                                                                                                                    |
  | `InvalidSelectionError` | the selection is structurally invalid                                                                                                                                                                                    |
  | `InvalidAttrsError`     | the attrs fail the registry rules                                                                                                                                                                                        |
  | `InvalidChildError`     | the type is not allowed under the parent                                                                                                                                                                                 |
  | `UnknownRowError`       | the row id is not in rows/rowOrder                                                                                                                                                                                       |
  | `UnknownColumnError`    | the column is not in the table set                                                                                                                                                                                       |
  | `ExternalDatabaseError` | a row command on an external (tableId) database                                                                                                                                                                          |
  | `InvalidCellValueError` | the value does not match the column type                                                                                                                                                                                 |
  | `InvalidGeometryError`  | invalid geometry / incomplete merge                                                                                                                                                                                      |
  | `InvalidMarkError`      | the mark input is structurally invalid                                                                                                                                                                                   |
  | `InvalidOperationError` | the operation is invalid for the doc's shape (root, into a descendant, marks in code, …)                                                                                                                                 |
  | `InvalidAttributeError` | doc-attribute: a reserved key (a document key or an Object.prototype key), a value outside `string \| number \| boolean \| string[] \| mention-ref (id-only) \| typed value`, a non-permutation order, a rename conflict |
  | `InvalidSnapshotError`  | the loadDoc/fromJSON input is not a full valid doc                                                                                                                                                                       |
  | `DestroyedViewError`    | a method call after `SelectionView.destroy()`                                                                                                                                                                            |

- **No persistence inside the package**: snapshot/update storage is a
  consumer-side concern.

## 6. Design criteria

The engine is designed against the following criteria:

1. **Determinism**: a command sequence produces a stable `toJSON()`
   (the doc id is injected).
2. **Convergence**: two `Doc`s exchanging updates in random order, with
   losses and duplicates, reach equal final `toJSON()`.
3. **Undo/redo** never conflicts with concurrent remote updates.
4. Commands never expose raw Yjs types on output (only the explicit
   `doc.raw` escape hatch and the `applyUpdate` input).
5. **Batching**: N commands inside `transact` produce one update on the
   wire.

## 7. Public export surface

The package publishes from `packages/core/src/index.ts`. The public
values: `PACKAGE`, `Doc`, `createDoc`, `openDoc`, `loadDoc`,
`fromJSON`, `DEFAULT_TABLE_COLUMN_WIDTH`, `ATTRIBUTE_TYPES`,
`resolveTableGrid`, `isMergeableRect`, `createSelection`, `SelectionView`, `attach`, `presenceSelectionOf`,
`WsSyncProvider`, `BLOCK_REGISTRY`, `MARK_REGISTRY`,
`PAGE_BLOCK_TYPES`, `LEAF_BLOCK_TYPES`, `CALLOUT_ICONS`, `flattenDoc`,
`validateDoc`, `validateBlockAttrs`, `validateMarkSet`, `isHexColor`,
`isSafeLinkHref`, `isSafeEmbedSrc`, `linkHrefKindOf`,
`normalizeHrefInput` (the WHATWG href normalization: the mid-string
U+0009/U+000A/U+000D strip + the C0/space trim), and the error classes
listed in §5.

The public types: `AttrsFor`, `Change`, `CreateDocOptions`,
`OpenDocOptions`, `InsertBlockArgs`, `InsertBlockPosition`,
`MarkInput`, `Selection`, `TextPoint`, `ZOrderAction`, `TableInput`, `TableMergeRect`, `TableGridPoint`, `TableGrid`, `GridAnchor`, `GridCellInput`,
`PresenceSelection`, `PresenceState`, `SyncProvider`, `SyncSession`,
`Unsubscribe`, `WsLike`, `WsSyncOptions`, `LinkHrefKind`, and the
schema types: `Block` (plus `RootBlock` — without `RootAttrs`: root has
no attrs; plus the per-type `*Block`/`*Attrs`:
paragraph/heading/quote/list-item/callout/code/table/table-row/
table-cell/image/file/embed/divider/database/sync-embed + canvas:
surface/shape/connector/frame/canvas-text/group), `BlockAttrsPatch`,
`BlockContent`, `BlockId`, `BlockSpec`, `BlockType`, `DocJSON`,
`DocMeta`, `DocAttributeValue`, `OpaqueBlock`, `Geometry`, `CanvasRef`,
`ConnectorSector`, `SyncEmbedRef`, `TextRun`, `MarkName`, `MarkSet`, `MarkSpec`,
`MarkFieldSpec`, `MentionKind`, `MentionMark`, `MentionRef`,
`AttributeType`, `TypedAttributeValue`, `DatabaseColumn`,
`DatabaseAttrs`, `DatabaseBlock`, `DatabaseCellValue`,
`DatabaseCellType`, `DatabaseFilterCondition`, `DatabaseFilterPayload`,
`DatabaseSavedView`, `DatabaseSortKey`, `ValidationError`, `TextAlign`.

Note: `getPendingStats()` returns a `{ pendingBytes, overflow }`
structure, but the `PendingStats` type is not part of the public export
(it is structurally accessible).

## 8. Non-goals (explicit)

- **UI** (rendering, selection gestures, keyboard, clipboard, DnD,
  viewport) — `docblocks-react-ui` (a peer on core); core stays
  headless.
- **Server** — the package pulls in no backend; any Yjs-compatible
  server (Hocuspocus, y-websocket, `pycrdt`) is a receiving side.
- **Blob resolution** — the schema stores consumer-owned keys
  (`image.src` / `file.fileId`); the consumer provides a store (in
  react-ui — the package's `blobStore` prop, with optional
  `getMeta`/`downloadUrl` for the meta-only stand: a block resolves the
  metadata first and fetches the bytes only for renderable MIMEs);
  there is no core-level blobs API and none is planned.
- **Persistence** — snapshot/update storage is the consumer's concern.
