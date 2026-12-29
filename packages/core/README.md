# docblocks-core

The headless CRDT document engine for docblocks — the data half: the
document model, the editing commands, the selection, and the sync
transport. There is no UI in this package; rendering and editing live in
[`docblocks-react-ui`](https://www.npmjs.com/package/docblocks-react-ui).

The engine is built on [Yjs](https://yjs.dev) (a CRDT): documents converge
across peers even when updates arrive out of order, duplicated, or with
losses. The only runtime dependencies are `yjs`, `y-protocols`, and `lib0`.

## Install

```sh
npm i docblocks-core
```

The package is ESM-only (`import`, not `require`); it stands Node
`^22.22.2 || ^24.15.0 || >=26.0.0` (the `engines` field).

A document is created, edited with commands, and read back as plain JSON —
every read returns a **snapshot** (a plain object), never a live Yjs
reference, so mutating a returned block does nothing.

```ts
import { createDoc, fromJSON } from "docblocks-core";

const doc = createDoc({ id: "my-doc" });

const para = doc.insertBlock("paragraph");
doc.insertText(para, 0, "hello world");
doc.setMark(para, 0, 5, { type: "bold" });

const json = doc.toJSON(); // { v, id, title, avatar?, createdAt, attributes?, attributesOrder?, blocks }
// …persist or send `json` …
const restored = fromJSON(json); // a fresh Doc over the same data
```

Commands are `Doc` methods. Each command runs inside a transaction — one
undo step, one wire update. Batch several into a single step with
`transact`:

```ts
doc.transact(() => {
  const h = doc.insertBlock("heading", { level: 1 }, { after: para });
  doc.insertText(h, 0, "Title");
}); // one undo step, one wire update
```

The block and mark registries drive the command types: `doc.insertBlock`
accepts only a known block type, and its `attrs` are required exactly when
the type demands them — `doc.insertBlock("heading", { level: 7 })` is a
compile-time error. Unknown input throws a typed error
(`UnknownBlockError`, `InvalidRangeError`, …); commands never no-op
silently.

## The Doc

`createDoc(options?)` builds a document with only the root block (an empty
page — no auto first paragraph; the react-ui editor guarantees the trailing
editable paragraph). `openDoc({ id })` opens an EXISTING document instead:
the state is the server's and arrives over sync, so the doc starts with a
completely unwritten CRDT state, the `attach` bootstrap sends nothing, and
an unchanged document gains no version on the server. Until the first sync
its reads are empty and `doc.meta.id` reports the opened id (a JS-side
stand, not document data); the document belongs to that state, so a local
write before it arrives is rejected with `InvalidOperationError`. The other
entry points:

- `fromJSON(json)` — import the content into a new `Doc` with fresh CRDT history. Two imports of the same JSON have matching block IDs but do not share text history; merging them can discard edits to the same block. To start collaboration from JSON, import it **once**. Give other replicas that document's `encode()` snapshot via `loadDoc`, or let them join its sync session with `openDoc({ id })` and `attach`.
- `loadDoc(bytes, updates?)` — restore a full binary snapshot. For a stored base and its update log, pass the complete log as the second argument. It replays before normalization, including edits to legacy nested child lists. After migration, use `applyUpdate` for ongoing edits to the flat layout.
- `doc.toJSON()` — the JSON snapshot (`{ v, id, title, avatar?, createdAt, attributes?, attributesOrder?, blocks }`).
- `doc.encode()` / `doc.encodeUpdate(stateVector?)` — the encoded full
  state / the incremental update.
- `doc.applyUpdate(bytes)` — apply an encoded update (the remote-apply path).

`doc.applyMaintenancePatches(patches)` applies consumer-owned repairs. Canvas
patches use `{ id, geometry?, attrs? }`: geometry is partial, and `attrs` is
limited to the connector route fields `start`, `end`, `points`, and `sectors`.
A linked database block (one with a `tableId`) accepts only
`{ id, attrs: { filter: DatabaseFilterPayload } }`, with no geometry or other
attributes. Call it outside user transactions. The whole batch is validated
before any write; changed patches share one synced transaction without an undo
step or a reset of existing redo history. An empty or unchanged batch makes no
write. The JSON format version is unchanged.

`doc.raw` exposes the underlying `Y.Doc`; it is an explicit escape hatch
and its shape is not guaranteed.

## Commands

Editing goes through the semantic API (the only path for normal editing).
The commands translate into `Y.Doc` mutations inside a transaction:

- **Blocks** — `insertBlock`, `updateBlock`, `moveBlock`, `removeBlock`,
  `changeBlockType`.
- **Text** — `insertText`, `deleteText`, `setMark`, `unsetMark`, and the
  range forms (`deleteTextRange`, `setMarkRange`).
- **Document meta** — `setTitle`, `setAvatar`, `setGeometry`, `setZOrder`.
- **Document attributes** — `setAttribute`, `removeAttribute`,
  `renameAttribute`, `reorderAttributes` (the `meta.attributes` record);
  a block's own attrs over `removeBlockAttr`.
- **Database rows** — the row commands (`insertRow`, `setCell`,
  `removeRow`, `moveRow`, …). Inline `user` cells store a mention ID;
  `url`, `email`, and `phone` store non-empty strings. A `rating` is an integer
  from 1 to `column.rating.max` (default 5). `DatabaseRating` also specifies
  the icon style and hex color. A view's `summaries` array stores only the
  selected operations and column IDs, never the computed values.
- **Tables** — `insertTable` creates a populated native table; `insertTableRow`, `removeTableRow`,
  `insertTableColumn`, `removeTableColumn`, the move / duplicate / color /
  width commands, and `setTableRowColor`.

`doc.insertTable(input: TableInput, at?: InsertBlockPosition): BlockId` inserts
one new table and returns its ID. `input.rows` is a nonempty rectangular grid:
each cell is an array of paragraph `TextRun` objects. Optional `merges` are
`TableMergeRect` objects `{ row, col, rowspan, colspan }`, using zero-based
anchor coordinates and positive spans. Rectangles must fit the grid, not
overlap, and contain no text in covered cells outside their anchor. Optional
`indent` sets the table indent. `at` uses the same parent and sibling placement
as `insertBlock`; an explicit ID must be fresh. Validation precedes writes,
and the complete new layout is inserted in one transaction. This operation
creates a new table; it does not replace or lay out an existing table.

Reads: `getBlock(id)`, `getChildren(id)`, `getRuns(id)`, `getText(id)`,
`getTextLength(id)`. History: `undo()` / `redo()` (with the `canUndo` /
`canRedo` getters) — one `transact` is one undo step, and a command batched
into a `transact` is one step across the batch.

## Sync

`attach(doc, provider)` connects a `Doc` to a `SyncProvider`, routing local
transactions out and remote updates in. It subscribes to incoming updates
before sending a bootstrap. If the document already held CRDT state before
subscription, its full-state bootstrap includes any state the provider
replayed synchronously during subscription. That replay is not sent as a
separate update. An unwritten document opened with `openDoc` sends no
bootstrap, even if it receives a synchronous replay. Call `detach()` on the
returned session to stop routing.

`WsSyncProvider` speaks the standard y-protocols wire over a WebSocket
(wire-compatible with a standard y-websocket / pycrdt server):

```ts
import { WsSyncProvider, attach } from "docblocks-core";

const provider = new WsSyncProvider("wss://my-server/ws/room-1", {
  token: "…",
});
await provider.connect();
const session = attach(doc, provider);
// … on teardown:
session.detach();
```

`connect()` resolves when the socket opens and sends sync step1, not when
initial sync completes. To act on the room's initial state, attach before
connecting and pass `onInitialSync`: it runs after the first sync step2
reply is applied on each connection. `maxFrameBytes` defaults to 16 MiB per incoming
message. If a message exceeds the limit, the provider discards it without
decoding or applying any part, closes the connection, then invokes
`WsSyncOptions.onFrameTooLarge({ frameBytes, maxFrameBytes })` if supplied.
There is no automatic reconnect. Call `connect()` explicitly to retry; for
snapshots that exceed the limit, create and connect a new provider with a
higher `maxFrameBytes`. The wire format is unchanged.

`maxPendingBytes` defaults to 4 MiB. Crossing this threshold sets the
offline overflow flag but does not truncate the state sent on open.

Reactivity: `doc.onChange(handler)` fires for every transaction;
`doc.onRemoteChange(handler)` fires for non-local-origin transactions only
(the feed a sync consumer's write-back guards hook into).

## Selection

Selection is client / view state, not document data — it is not in the JSON
and not in document updates. `createSelection(doc)` builds a `SelectionView`
over the doc; other clients' selections travel only in the ephemeral
awareness channel (the presence payload). `presenceSelectionOf(selection)`
projects a selection into the presence payload shape.

## Data format

The JSON format is `v: 1`: the document fields (`id`, `title`, the
optional `avatar`, `createdAt`, the optional `attributes` record — the
document's consumer-owned metadata — and the optional `attributesOrder`
array — the attributes' display order, a permutation of the `attributes`
keys — normalized in `fromJSON` / the validator) at the top level, plus a
**flat block map**
(`id → block`) with explicit order via `children: [blockId]`. Page lists
are flat: `indent` describes nesting. Structural containers such as tables
own their children. Text is exported as `content: [{ text, marks }]` runs.

For known types, `updatedAt` and the block's internal `parent` are not exported,
table column widths are exported by position but stored by column ID, and canvas
`zIndex` is derived from the surface's child order. Empty block `attrs` maps are
omitted from JSON. For older binary snapshots without an `attrs` map, the Yjs
`legacyAttrs` fallback recovers keys lost during concurrent map creation without
reviving explicitly deleted keys. Binary column-removal markers keep cells made
concurrently for a deleted column out of JSON without discarding their undo data.
For an unknown block type, an import also
preserves run fields and boundaries that the canonical text cannot represent.

The v1 registry covers the page types (`paragraph`, `quote`, `heading`,
`list-item`, `callout`, `code`, `divider`, `image`, `file`, `embed`,
`sync-embed`, `table` / `table-row` / `table-cell`, `database`), the six
canvas types (`surface`, `shape`, `connector`, `frame`, `canvas-text`,
`group`), and `root`. File-backed blocks
hold only consumer-owned ids: `file.attrs.fileId` for attachments/PDF and
`image.attrs.src` for inline images; bytes and file metadata live outside the
document. The v1 marks
are `bold`, `italic`, `strike`, `underline`, `code` (exclusive), `link`,
`color`, `highlight`, and `mention`. The type lists stand exported
(`PAGE_BLOCK_TYPES`, `LEAF_BLOCK_TYPES`, `BLOCK_REGISTRY`,
`MARK_REGISTRY`, `CALLOUT_ICONS`).

The block and mark registries are the extension point. Adding a block type
or mark is additive (a minor): the registry entry plus a renderer; the
validator and the commands stay registry-driven. The reader tolerates the
unknown: an unknown block is preserved on export but omitted from the
built-in editor view; an unknown mark is preserved on its run and the text
remains visible without that formatting; the validator is strict (`validateDoc` reports
only known types and marks — it protects the data you own). A breaking
change is a major: the reader rejects the unknown major, and a migration
helper converts the data. `flattenDoc(json)` normalizes the legacy nested
shape into the flat page model at load.

## Validation

`validateDoc(json, lenient?)` returns the list of validation errors (empty
is valid). Strict (the default) is the writer's contract — it checks the
known types and mark values. Lenient is the reader boundary — unknown types
and marks pass through (the reader preserves them), so a reader of `v1.0`
can safely load `v1.5` data.

## Non-goals

This package is deliberately headless. It does not ship a UI (that is
`docblocks-react-ui`), a server (any Yjs-compatible server is the receiving
side), or blob resolution (the consumer provides a `BlobStore`). It holds no
persistence — snapshot and update storage is a consumer-side concern.

## Further reading

The repository's `docs/` directory carries the deep reference: the full
public API (`docs/api.md`), the data format and versioning rules
(`docs/data-format.md`), the selection model (`docs/selection.md`), and the
architecture in depth (`docs/architecture.md`).
