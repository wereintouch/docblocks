# Gotchas

Implementation gotchas of the docblocks editor: the Yjs/CRDT traps, the
browser-engine quirks, the React rendering contract, and the packaging
rules. Each entry states the pitfall and the rule that avoids it.

- **A model selection may carry no DOM rect** (the canvas/page switch
  re-seats it over a re-mounted page; a popover's Escape parks the focus):
  `Range.getBoundingClientRect()` then stands a zero rect, and any anchor
  math from it lands at the page origin — above the editor root, over the
  consumer's chrome. Floating editor surfaces (the format toolbar) anchor
  only off a measurable rect and never above the root's upper edge
  (`format-toolbar-anchor.ts`; pinned by `view.spec.ts`).
- **JSX attribute strings do not process backslash escapes** (and the
  bundler parses a lone `\2` as a JS octal literal): a CSS escape such as
  `"\200b"` cannot travel through a utility arbitrary-value class in a
  component source — `content-['\\200b']` ships as a double-backslash and
  CSS renders the LITERAL text `\200b`. CSS escapes stand in the structural `styles.css` rules
  (the `:empty::after` zero-width caret seat for the text-block inner and
  the empty-cell activation layer).
- **A closing popper menu must stay transparent to pointers.** A
  portaled popper's wrapper (`div[data-radix-popper-content-wrapper]`)
  stands `pointer-events: auto` while its closed content runs the exit
  animation; a press landing over that area in that ~100–150 ms window is
  swallowed instead of reaching the row / cell below. Two stands are
  required: `styles.css` keeps the wrapper transparent while it carries a
  closed content (the `:has` rule), and the content ITSELF stands
  `pointer-events-none` under `data-state="closed"` (the shared
  `DropdownMenu` and `Popover` classes) — the wrapper rule alone is not
  enough: the content's own `pointer-events-auto` base class re-enables the
  inherited `none` on the content element (e.g. a fading database
  cell-editor box swallowing the region-drag's pointerdown).
  Radix sets `data-state="open" | "closed"` on the popper content — never
  boolean `data-open` / `data-closed`: an enter/exit class keyed on the
  boolean variants compiles but never applies (`animationName: none` — the
  content teleports in; the `DropdownMenu`'s `data-[state=…]` form is
  the reference).
- **Portaled content stands the standard tokens, not the `--docblocks-*`**
  ones. The `--docblocks-*` theme tokens are mapped on the editor root
  (`[data-slot="docblocks/editor"]`); a Radix `Portal` renders into
  `document.body`, OUTSIDE that root, where the `--docblocks-*` custom
  properties are undefined — an arbitrary-value utility such as
  `bg-(--docblocks-page-card-background)` / `border-(--docblocks-table-
border-color)` there compiles to `var(…, )` with no value and the
  element stands its UA default (a transparent background + a bare white
  border). Portaled content (the popover / dropdown / select / tooltip
  content, and anything rendered inside it) must use the standard tokens
  (`bg-popover`, `border-border`, `text-foreground`, `text-muted-
foreground`, `bg-accent`, `rounded-md`) — the same set the shared
  `PopoverContent` / `DropdownMenuContent` base classes stand (a filter
  popover otherwise stands transparent with white borders; a rename input
  a white UA border).
- **Tests resolve sibling packages from `dist/`** (like published
  consumers): the root `check` builds before testing; a fresh checkout
  needs `npm install` + `npm run build` before `npm test` in
  `packages/react-ui`. The playground (dev server and e2e) consumes
  `docblocks-react-ui` the same way (no vite alias — the entry + the
  optional subpaths resolve through the exports map to dist) — after a
  react-ui source change, `npm run build` again before `make dev` /
  `make e2e`, or they run against a stale build (`make check` / `npm run
check` build first and are safe). A long-lived playground tab also keeps
  a stale dist: the dev server does not HMR the built package's files
  (outside the project root), so after a react-ui rebuild a hard reload
  (or a new tab) is required — an old tab otherwise keeps the pre-rebuild
  behavior.
- **The `./pdf` subpath's pdfjs worker + JBIG2 decoder use static package
  references, resolved over the CONSUMER's bundler.** pdfjs needs its
  worker file at runtime; `new URL("pdfjs-dist/build/pdf.worker.min.mjs",
import.meta.url)` (the bare specifier, `src/pdf/pdf-worker.ts`) makes the
  CONSUMER's bundler emit the worker as a bundle asset (a bundled consumer
  gets the emitted relative path; the static-ESM dist consumer gets the
  absolute package URL — `directoryUrl` keeps both valid), no copy step
  into the package's dist (the subpath must not ship a worker copy of its
  own over the consumer's `pdfjs-dist` peer). The
  JBIG2 decoder (`pdfjs-dist/wasm/jbig2.wasm`) is loaded over the
  main-thread `PdfBinaryDataFactory` (the decoder's `wasmUrl` fetch needs
  the CONCRETE emitted asset URL — a bundler may hash the filename, so the
  factory fetches `JBIG2_URL` as-is). An unreachable worker asset degrades
  the preview to the native viewer (the HEAD probe's `console.warn`);
  in jsdom the worker is never loaded (the fetch / canvas fails first),
  so the unit test pins the error→iframe fallback.
- **The embed iframe's sandbox is maximally restrictive by default.**
  The default
  (`DEFAULT_EMBED_SANDBOX`, exported) is
  the empty string: no scripts, an opaque origin (no `allow-same-origin` —
  the embedded content cannot reach the parent's DOM / state / cookies,
  even a same-origin URL), no forms, no popups. The embedded content stands
  untrusted by default — embed srcs are document-authored data. An
  interactive or same-origin embed is the consumer's explicit opt-in over
  the `EditorProvider.embedSandbox` policy (e.g.
  `allow-scripts allow-same-origin` for a trusted app whose own storage
  must stand — a dashboard over an opaque origin crashes over the
  `localStorage` `SecurityError`); `null` stands no sandbox (the fully
  trusted embed). Note the consequence of the default's `allow-scripts`
  absence: an embedded app that needs scripts or its own storage renders
  inert until the consumer grants them explicitly.
- **The embed's pan/zoom is the doc's data over the wire (the persisted
  view) — the A/B panes share it.** A pane's gesture
  writes the block's `zoom` / `panX` / `panY` attrs (the 250 ms debounce's
  rest; the wire's precision: the 1% zoom, the 0.1 px pan — the
  floating-point's residue's guard), so a B-side assertion over the view
  must wait for the debounce's write + the wire's convergence (`expect.poll`
  over the doc-API's read, the e2e's `SETTLE`). The identity's rest stands
  the null idiom (the attrs' clear), so a sequence that ends at the
  identity leaves the attrs either unwritten (the fast burst's timers
  cancelled) or cleared — assert the EFFECTIVE view (the null idiom's
  restore), not the attrs' exact shape.
- **E2E: a B-side (remote-client) assertion after a network op must wait
  for convergence — a one-shot read catches B mid-convergence (a flake
  class).** The A/B specs sync over the relay; B's doc converges
  asynchronously over the wire. A one-shot `expect(await blockOf(b, …)).toBe(…)`
  (or `shapeAttrs` / a doc-API read / `toHaveLength`) captures B's value ONCE
  and asserts — under full-suite load (4 workers) the wire update can land
  after the read, so it flakes (and re-passes in isolation). Use `expect.poll(
() => read, { timeout: SETTLE }).toBe(…)` for doc-API reads and
  `expect(locator).toHaveCount/toHaveText/toHaveAttribute(…, { timeout })`
  for the DOM. A B-side assertion over the doc's guaranteed trailing
  paragraph (`${docId}-tail`, the tail contract) must wait for it over the
  wire round-trip before a reference snapshot (the peer's remote-feed guard
  stands it — a "stable JSON" settle is insufficient: the doc is quiescent
  before the peer's write arrives).
- npm 12 blocks dependency postinstall scripts by default (fsevents warning
  on install — harmless: platform binaries ship as optional packages; the
  Vite dev server falls back to polling if fsevents is not built).
- **The browser's `WebSocket.send` throws in the CONNECTING window**
  (between the socket's creation and `onopen`) — and `localTransact`
  stamps `meta.updatedAt` on every `doc.transact()`, so ANY transaction
  (incl. an empty-body one) produces a wire update. A provider that
  gates sends on socket presence (not on the open state) crashes the app
  on mount (the empty `#root`) the moment an update lands before open.
  `WsSyncProvider` gates on the `#open` flag and buffers to `#pending`
  (flushed on open); the fake relay mirrors the rejection (its `send`
  throws pre-open) — `ws-provider.test.ts` pins the buffering.
- **Yjs 13.6's `afterTransaction` callback receives `(transaction,
doc)`** — the origin is `transaction.origin`, NOT a second argument
  (a probe logs the Transaction object where "origin" is expected).
  Wire applies (and the escaped `raw` commits) stand no origin
  (`undefined`); the local commands and the undo manager stand their own
  symbols. `Doc.onRemoteChange` keys off `transaction.origin == null`.
- **Undo of a block deletion is not recovery of concurrent edits.** If one
  peer removes a paragraph while another types into it before seeing the
  removal, undo can restore the paragraph on both peers without the new text.
  This differs from concurrent text edits to a block that remains present.
- **A fresh `createDoc` with an existing doc id is a concurrent init**
  (both peers create the meta items): the concurrent `meta.title` write
  resolves by client id — assertions on WHICH title wins are
  non-deterministic. Tests that need a deterministic meta state load the
  settled state (`loadDoc(state)`) instead of re-creating.
- **Origin guard is critical**: local edits are never re-sent back; incoming
  remote updates must not retrigger mutations and must not clobber the local undo
  history; `onUpdate` delivers remote updates only (the guard is transparent
  inside `attach()`). `attach` also bootstraps the session with the full
  state (`provider.sendUpdate(doc.encode())`): the initial layout is written
  pre-attach, so incremental-only sync black-holes — see the pendingStructs
  gotcha below.
- **The canvas hit is resolved from the geometry, never from the DOM's
  paint order.** The DOM hit (`closest('[data-slot="docblocks/canvas-item"]')`)
  can only reach the top-most wrapper, so an object under another one — and
  every screen-px band — needs the resolver (`hit-stack.ts`). A new press
  path must go through `surfacePress` / `pressHitAt`; a DOM-based branch
  reintroduces the occlusion defect. The bands are screen px
  (`HIT_TOL_PX / zoom`), the connectors' band follows the rendered route,
  and a figure's zone is its box unless the fill is explicitly `none`.
  Corollary: unit tests press through the geometry (`test/canvas-press.ts`),
  and a press's client point IS the world point in jsdom (the container's
  rect is zero).

- **The shared Yjs skeleton must stay registered top-level types**
  (`doc.getMap("meta")`, `doc.getMap("blocks")`, `doc.getArray("rootOrder")`).
  Yjs merges registered types item-by-item; a
  `new Y.Map()`/`new Y.Array()` set as a map value is NOT shared by name —
  two peers that create the same doc independently replace the whole
  losing map on sync (~45% block loss, then lost local edits: writes to
  GC'd types are dropped silently). Everything nested under a block entry
  is single-authored (created by the block's author) and must stay that
  way; the root block's children live in `rootOrder`, not in its entry.
- **Yjs `pendingStructs` black hole**: an update applied to a doc that has
  never seen the sender's earlier client clocks stays permanently pending —
  the state vector stays empty and the doc re-sends the pending bytes to the
  next peer, which also cannot apply them (silent total loss). This is why
  `attach` bootstraps with the full state and why a fresh y-protocols room
  gets its base from the first joiner's bootstrap, not from increments.
- **Late attach recovers through the onUpdate accumulated-state
  stand.** A provider's `onUpdate` delivers REMOTE
  updates only, and the provider keeps its internal doc independent of any
  attached app doc: attaching a fresh doc to a provider that already
  completed the handshake left the app doc EMPTY (the provider's internal
  doc held the room state, but nothing delivered it to the late
  subscriber). Three parts stand the fix: (1) `attach` registers its
  remote subscription BEFORE the bootstrap send — a synchronous provider
  reply to the send stands lost over a send-first order; (2) the `onUpdate`
  contract gained the accumulated-state stand (the `onAwareness`
  current-list pattern): the provider delivers its full internal state
  (`Y.encodeStateAsUpdate`) once at subscribe time, then every remote
  update; (3) the delivery is GATED on the provider having received wire
  state (a step2 / an update, `#receivedSync`) — a pre-connect provider
  holds only the app doc's own buffered bootstrap, which is not incoming
  state (delivering it would stand the doc's own bytes as a remote update
  and trip a consumer's "first onUpdate = settled" heuristic — the
  playground's seeder). The CRDT merge makes the delivery idempotent over
  the app doc's own items (no-op re-apply, no echo — the delivery is
  inbound-only). A reattach after detach stands the state the provider
  received while the doc was out of the loop (the provider's socket keeps
  receiving).
- **The snapshot's schema major stands checked on the raw binary before
  conversion.** The snapshot read (`readMeta`)
  stands the reader's own major (`v: 1`), so a stored `meta.v = 2` would
  pass the validator unseen and be read silently as v1 — a reader of
  major N must never silently read N+1 data. `Doc.load` reads `meta.v`
  off the raw Yjs meta BEFORE `toDocJSON` / `validateDoc`: a `v: 2`
  (or any other number), a missing v, or a non-numeric v stand an
  `InvalidSnapshotError` with a clear message, before the content is
  interpreted. The JSON path (`fromJSON`) stands the same strict
  rejection through the validator (DOC_FIELDS requires v; `doc.v !== 1`
  errors) — the future-format test, not a v2 writer.
- **The reader boundary is lenient; the writer is strict (core).** `loadDoc` / `fromJSON` must open a newer v1 minor's document
  (a new block type, an unknown attr, an unknown mark) without losing data,
  while the writer still rejects those unknowns. The split: `validateDoc(json,
lenient)` — the STRICT mode (default, the writer's contract) rejects an
  unknown type/attr/mark; the LENIENT mode (the reader boundary) preserves an
  unknown type as an `OpaqueBlock` (only the structural invariants are checked:
  the children array is a string-id list with no self-reference / no dangling / no
  multi-parent, and the geometry is plain numbers) and preserves unknown
  attrs/marks as-is (known ones are still value-checked). `readBlock` (the typed
  accessor `getBlock` uses) returns `null` for an unknown type — the reader
  cannot type it; the EXPORT path (`readBlockSnapshot` / `toDocJSON` / `toJSON`)
  preserves the opaque block, and `writeOpaqueBlock` writes it as-is (no registry
  gating) so a re-save never loses it (the id stays in the root order, not
  dangling). `attrsToMarkSet` passes unknown mark fields through as-is (not only
  strings); known marks are still normalized. `DocJSON.blocks` is
  `Record<BlockId, Block | OpaqueBlock>`. `OpaqueBlock.type` is a plain `string`
  — a branded type was tried and EMPIRICALLY breaks TS narrowing (even
  `block.type === "paragraph"` fails to exclude the opaque member, since any
  string overlaps every literal). The UI (react-ui) filters the opaque blocks out
  of the store (`knownBlocks`), so it renders the known blocks and stands the
  unknown one ABSENT (no crash, no data loss); placeholder rendering is deferred
  (it would require the `OpaqueBlock` union to ripple through the whole UI store
  and the 103 direct `getBlock` call sites). Pinned by the acceptance tests
  (unknown mark survives the run; unknown type round-trips; fromJSON lenient /
  strict rejects) + a react-ui render test (the unknown block stands absent,
  no crash).
- **Reserved ids are rejected at every input boundary (core).** The id-keyed dictionaries in the JSON format (the blocks map, the
  database rows and cells) are plain JS objects. An id that collides with an
  `Object.prototype` key (`__proto__`, `constructor`, `toString`, …) does not
  create an own data key when assigned on a plain object — it reassigns the
  prototype (or is a no-op) — so such an id is silently LOST on the JSON round
  trip, and the `in` operator sees the inherited property (a dangling check
  for `constructor` wrongly passes). The fix rejects the reserved keys as ids
  at every input boundary (the `isReservedId` helper, `schema/id-safety.ts`):
  `createDoc` (the doc id = the root block's id), `insertBlock` (the block id
  and the seeded table column ids), `insertRow` (the row id), and
  `validateDoc` (the block / row / column ids, for the `fromJSON` hand-built
  JSON path — where `JSON.parse` creates `__proto__` as an OWN key, bypassing
  the `__proto__` setter, so the reader sees and rejects it). Cells are safe
  transitively (a cell key is a known column id, and reserved column ids are
  rejected); marks and attrs are writer-validated against the registry/spec
  (a reserved mark/attr name is an unknown name, rejected by the writer). The
  default randomId never collides; only an explicit user id, a custom
  generateId, or a hand-built JSON document can introduce a collision. Pinned
  by the acceptance tests (insertBlock / createDoc / fromJSON reject the
  reserved block id; the database row and column ids are rejected).
- **A `__proto__` text MARK stands the Yjs's limitation.** The text's layout is a single `Y.Text` whose
  character attributes are the marks (the single-`Y.Text` model): a raw-applied update can
  name a mark like an `Object.prototype` member (`__proto__`), and Yjs keeps
  the attribute in its format state but the attribute DROPS at the
  format→delta boundary (the `toDelta`-derived reader's path) — the mark is
  silently lost from the delta on read, while the typed `setMark`'s path
  rejects it (the strict mark spec). The reader's lenient posture is
  unaffected (an absent mark stands ignored); the data is not corrupt
  (the text itself is intact) — the hostile mark simply does not survive
  the wire read. No package-level guard is possible (the drop is inside
  Yjs's attribute→delta serialization); the input boundaries (the typed
  commands, the paste's gates) reject the name before the layout.
- **The create + delete race over one explicit id stands the client-id's
  winner (the CRDT property).** Two peers that concurrently create
  AND delete the same explicit block id converge to a valid state either
  way, but WHICH outcome stands is decided by the Yjs client id (the
  create's insert and the delete's tombstone resolve by the client id's
  order) — the losing side's content is dropped silently (the race
  probe: ~3/10 gone vs ~7/10 present over ten runs, the peer convergence
  10/10). This is a documented CRDT outcome, not a defect: the random id
  generator's collision window is the only realistic trigger (an explicit
  id is a consumer's choice, and a create + delete of the same id over
  the same window is a consumer-side race). The peer's exports are
  byte-identical either way (the sorted block keys — the `toJSON`'s
  stand), so the convergence's byte check stands over the winner's
  choice.
- **The table's stable id stands independent of the name.** The table's identity is the stable id,
  never the name. The reference bridge derives the id from the name's slug at
  the create (`table-<slug>`, the non-Latin name's empty slug over the random
  stand), and the repeat name stands the suffixed id (`table-<slug>-2`, …) —
  the id is deterministic over the same name set, and the doc's `tableId`
  references must survive a rename and a harness reload. The failure mode it
  prevents: re-deriving the id from the NAME at the restore (a rename + a
  reload would re-derive a fresh id and the doc's references stand stale —
  the Unknown table; a non-Latin name slugs to empty and the random id is
  non-deterministic across reloads). The stand: the id stands the create's
  name (the contract's `createTable` takes no id), and the playground's
  persistent bridge (harness-only) snapshots the stable `id` (in the
  `SnapshotTable`, over `snapshotOf`); the reload's restore re-creates the
  table under the slug the saved id implies and renames it to the saved name
  (the rename's stand over the create's id). Pinned by `bridge-types.test.ts`
  (the deterministic slug + the suffixed id on the repeat name) + the
  persistent-bridge e2e (create → rename → save → reload keeps the table id).
- **The reference bridge is single-process by design.**
  The in-memory reference bridge (`createMemoryDatabaseBridge`, the
  harness's `apps/playground/src/memory-bridge/`) has NO
  cross-tab / cross-process sync (the former `BroadcastChannel` echo is gone
  with the event-based surface): one instance per process — the harness's
  shared instance passed explicitly via `databaseBridge` (the package's
  per-page default is gone) — the row ids stand the per-table
  counter (`r-<tableId>-N`), and the idempotency receipts, the envelope outbox
  and the tombstones are process-local. The failure mode it prevents: standing
  the reference bridge's behavior as the pin of the consumer stack's
  concurrency semantics — the contract's wire (the envelope stream, the
  structured codes, the CAS) is the normative stand, and the consumer's
  backend is the real authority over the multi-writer behavior. The harness's
  cross-reload sharing stands the playground's persistent bridge's
  localStorage snapshot (the seed's restore), NOT a live cross-pane echo.
  Pinned by the persistent-bridge e2e (create → rename → save → reload
  keeps the table id — the restore over the snapshot, not a live echo) +
  `apps/playground/test/database-bridge-stream.test.ts`,
  `database-bridge-idempotency.test.ts` and
  `database-bridge-order-key.test.ts` (the single-instance stream, the
  idempotency and the order-key semantics).
- **The row's restore stands the `row.restored` event and the safe
  `not_found`.** `undeleteRows` is one atomic
  operation (independent of the input id order — a failed id stands no
  partial restore, no envelope over the failure) and publishes the commit's
  envelope with the `row.restored` events (one per restored row) — the row
  lands back over its preserved order key (the tombstone kept its physical
  seat, so the restore stands no key write). The consumer's physical GC (the
  reference's `gcTable`) drops the tombstone invisibly (no envelope, no head
  advance), and a restore of a GC'd row stands the safe `not_found` — the
  controller's undo over it stands the failed entry on the stack (the retry
  stand). Pinned by `database-bridge-row-restore.test.ts` (the atomic
  restore over the ids + the `not_found` over the GC'd row; the failed
  mixed restore's no-partial stand) + `database-bridge-hook.test.ts` (the undo over the
  GC'd row: the `not_found` + the retryable entry).
- **The in-use enum option's delete refuses over the batch.** The enum's options are the system table's rows, and a live
  cell of a `kind: "enum"` column stands the option's row id — deleting an
  option a live cell references (the scalar match or the many array's
  membership) stands the default refusal: the `enum.option_in_use` rejection
  over the batch's `ops[i]` path, the WHOLE batch's rollback (no partial
  envelope, no tombstone, no head advance) — the explicit replacement
  migration is the consumer's separate operation, never a plain delete.
  Pinned by `database-bridge-enum.test.ts` (the live-reference guard: the
  scalar's refusal over the no-envelope stand, the many array's membership,
  the mixed batch's full rollback).
- **The order-key's midpoint collapse stands the single `invalidate`
  envelope.** The order-key allocation follows the
  normative candidates (the head = the right bound − 1, the middle = the
  mean, the tail = the left bound + 1) over the RETAINED rows (a tombstone
  keeps its key — the bounds read the live + the tombstoned). The failure
  mode it prevents: the IEEE-754 midpoint collapse (the consecutive middle
  inserts exhaust the gap below the double's ulp) leaves a non-strict /
  colliding key and corrupts the `(orderKey, rowId)` total order. The stand:
  the full baseline rebalance WITHIN the same transaction — the retained
  sequence rewrites to the dense integers 1..N, the bounds re-read, the
  candidate re-validated, the original op written exactly once — and the
  batch publishes ONE `invalidate` envelope (the canonical receipt, `events:
[]`) instead of the row frames; the stream continues over the fresh head.
  Pinned by `database-bridge-order-key.test.ts` (the 60-midpoint-insert: the
  single `invalidate` over the 60 envelopes, the 62 distinct finite dense
  keys after, the next insert's plain `commit`).
- **The page cursor is SIGNED by the bridge and bound to its snapshot `R`
  and its query's fingerprint.** `queryNextPage` only follows the `snapshotTable` over the
  opaque keyset cursor — the cursor carries the table, the `R` and the
  signed canonical query's fingerprint (the client never constructs one).
  The cursor is the `v3:<canonicalJson>.<signature>` token: an HMAC-SHA256
  over the payload under the bridge's per-instance key (`cursorKey` option,
  the default a fresh CSPRNG key) — the pure SHA-256 / HMAC stand in
  `apps/playground/src/memory-bridge/cursor.ts` (the platform `crypto.subtle` stand, runs under
  node / jsdom / the browser). The signature is verified FIRST: a tampered
  payload, a foreign key's token, or the legacy unsigned `v2:` token rejects
  with `cursor_expired` BEFORE the expiry / fingerprint / boundary checks
  (the verified payload is the only trusted input). The failure mode the
  signing closes: the keyless FNV-1a fingerprint let a coordinated rewrite
  of the cursor + the fingerprint through the integrity check. The failure
  mode it still prevents: a stale page's continuation over a moved head /
  a foreign query stands the skip / duplicate rows. The stand: a foreign
  fingerprint, a foreign `asOfSeq`, a tampered / unsigned / foreign-key
  token, or ANY commit that advanced the table's public head after `R`
  rejects with `cursor_expired` — the recovery is the fresh `snapshotTable`
  (the controller's `loadMore` re-baselines over the code, not the error
  stand). Pinned by `database-bridge-page.test.ts` (the cursor's
  pagination + the expiry over the commit after `R`; the foreign
  fingerprint / the foreign
  `asOfSeq`'s `cursor_expired`; the tampered / the forged / the flipped /
  the foreign-key / the legacy-`v2` token's `cursor_expired`; the fixed
  key's deterministic signature — the oracle's recomputation — + the
  cross-instance fingerprint agreement).
- **The stream's `prevSeq` chain stands the loss detector.** The controller applies the replay / the live envelopes
  strictly in the `seq`'s order and dedups the at-least-once delivery by the
  applied `seq`. The failure mode it prevents: a silent envelope loss (or an
  out-of-order frame) patching the page with a gap. The stand: the chain's
  `prevSeq` link — the loss's detection by the chain, NOT the seq's
  arithmetic — a duplicate / out-of-order / gapped frame stands the FULL rebaseline (the
  fresh `snapshotTable` + the re-subscription over the fresh `R`), and the
  observer's `reset` signal (the `replay_expired` / the `permission_lost` /
  the `gap_detected`) stands the same path. Pinned by
  `database-bridge-hook.test.ts` (the at-least-once dedup + the rebaseline
  over the broken `prevSeq` chain: the 3 snapshots + the 2 subscriptions) +
  `database-bridge-stream.test.ts` (every envelope chains over its
  predecessor's `seq`).
- **The connect promise stands the connection ATTEMPT (core).** The old connect() resolved over any non-null `#socket`, so a
  second call during the CONNECTING window resolved BEFORE the open (a
  lie), and a `disconnect()` before the open left the pending promise
  unsettled forever (disconnect clears `#socket` before the socket's
  onclose, so the stale-socket guard skipped the reject). The provider
  now keeps one shared attempt (`#connectPromise` + `#connectReject`):
  concurrent connect() calls over the CONNECTING window return the same
  promise (they settle together on the open), a cancel (disconnect before
  the open) or an unexpected close before the open rejects it, and a
  connect after that starts a fresh attempt (a new socket). The stored
  reject stands the raw executor reject (a promise settles once — a
  second settle is a no-op); the cancel paths clear the attempt's fields
  before they settle it.
- **yjs 13.6 `on()` returns the handler, not an unbind.** `Doc` and
  `UndoManager` extend lib0 `ObservableV2`, whose `on(name, f)` returns `f`
  itself (NOT a detach function — the old `Observable` returned `undefined`).
  To detach, keep the handler reference and call `off(name, f)`. Calling the
  stored "unsubscribe" (the handler) runs it with no args and leaves it
  attached. Pinned by `SelectionView.destroy()` + a lib0 probe.
- **Text block editing model (react-ui).** A text block is a plain
  wrapper element (the block's `data-block-id`/`data-slot`/attrs) holding
  an inner contenteditable (`data-slot="docblocks/block-content"`) — the
  split is what keeps nested-list text out of the parent's editable. The
  text DOM is managed imperatively from the store runs (`runs-dom.ts`);
  React never reconciles a browser-edited subtree. Every input commits a
  single-region diff (inner DOM text vs store text) in one `doc.transact`
  (one undo step); block gestures (Enter split, Backspace merge, Tab
  nesting) are doc commands in one transact each — the doc is the source
  of truth, the DOM rebuilds store-driven. Caret/selection rebasing across
  changes uses the core point rule (insertion exactly at the offset does
  not move it; a deletion covering it keeps it at the deletion start) —
  the UI rule must stay in lockstep with core's `selection/rebase.ts`
  (pinned by unit + e2e). A range with text endpoints in different blocks
  maps to `kind: "text"` with block IDs and offsets. Selecting whole blocks
  through the gutter uses `kind: "blocks"` instead.
- **Text content is a single `Y.Text` (core layout).** The
  block's `content` is one `Y.Text` whose character attributes are the marks
  (the JSON runs are derived from `toDelta`). Yjs pitfalls pinned here:
  (a) a bare `insert(pos, text)` inherits the preceding character's format —
  always pass the attrs object (even `{}`) so plain text does not inherit;
  (b) writing a document's runs — use `applyDelta` (the exact runs), not a
  sequential `insert` loop, which would inherit the format across run
  boundaries; (c) Yjs has no `unformat` — removing a mark is
  `format(from, to, { name: null })` (a batch of nulls drops several at once);
  (d) the exclusive `code` mark replaces the others via a null batch, and a
  non-exclusive mark is applied only to the spans carrying no exclusive mark
  (`exclusiveFreeSpans` over `toDelta`). The `selection/deltas.ts` tracker
  reads the flattened string via `content.toString()` and its event gate is
  `path === [blockId, "content"]` (the same for insert and format).
- **A block's parent is a single CRDT field `parent` (core layout).**
  The parent is an explicit `parent` field on the
  block entry (a Yjs-layout-only field, like `meta.updatedAt`; it never
  reaches the JSON — `fromJSON`/`writeDocument` derive it from the JSON
  tree). `insertBlock` and `moveBlock` set it; `findParent` reads it
  (falling back to the children-array search when absent, for legacy
  state). A concurrent move of one block into two different containers
  used to leave the id in both containers' `children` arrays (a duplicate
  reference — `validateDoc` flagged it; removing the "losing" container
  deleted the block and its text). The `parent` field is a single Yjs
  value, so the concurrent sets converge to one parent. The read and remove
  paths key off `parent`, not raw array membership: `readChildren` filters
  a container's children to those whose `parent` is that container (the
  non-parent containers' arrays drop the phantom), and `removeBlock`
  collects the subtree by `parent` (a phantom is not deleted with the
  foreign container). `children` arrays keep the order; the parent field is
  separate. JSON format and the public API are unchanged.
- **The canvas z-order is derived from the children order (core layout).** The surface's `children` order is the single source
  of the z-order; each canvas element's `zIndex` attr is a derived dense
  1..N mirror (1 = bottom). A concurrent insert into the same surface left
  the stored mirror stale (each peer wrote its own local position, so two
  elements could both stand at 1) and the strict validator (dense 1..N)
  rejected the snapshot (`loadDoc` threw). The read path derives the dense
  index: `derivedZIndex(ydoc, id)` computes the element's position among the
  surface's canvas elements from the (converged) children order — filtered
  by the `parent` field (a phantom does not count) and deduplicated
  first-occurrence (a concurrent reorder can leave duplicate ids in the raw
  array) — and `readBlock` sets it. A surface with no `zIndex` at all is the
  legacy form and is left untouched (the lenient reader derives the order
  from the children position). `normalizeZOrder` (schema) re-derives the
  dense index from the children order and is applied in `fromJSON` before
  `validateDoc` (migration of saved snapshots). The stored `zIndex` remains a
  best-effort mirror refreshed by the local commands; the read value is the
  canonical one.
- `surface.children` is **z-order**, not reading order — the only such case
  in the schema.
- **The table's column set is a shared CRDT array `columnOrder` (core
  layout).** The table's column count was a scalar
  `cols` (LWW) while its cells are CRDT blocks (they accumulate): two
  parallel column inserts resolved `cols` to 2 but stacked 3 cells per row
  → the strict validator and `loadDoc` rejected the converged snapshot.
  The column is now a shared entity with a stable identity: `columnOrder` is
  a top-level block field (a `Y.Array` of column ids, like the database's
  `rowOrder`), the count is derived (`columnOrder.length`), and each
  `table-cell` carries a `columnId` binding it to a column (the insert path
  sets it automatically from the cell's position). Because the tokens are
  stable ids in the JSON, the array converges on sync the way `rowOrder`
  does (a derived no-id array would not — a block-entry Y.Array is
  single-authored, and each peer rebuilding it on load would union into
  duplicates).
- **Column widths are stored identity-keyed, not positional (core layout).** `attrs.columnWidths` in the JSON is a positional
  `number[]`, but the CRDT image is a `Y.Map` keyed by `columnId` (LWW per
  key). A positional array's element ops (delete+insert) do NOT converge
  under a concurrent width-set + column-move of one slot — they leave a
  third entry (3 widths for 2 columns) and the validator rejects it. Keyed
  storage converges per key, and a column move never touches the widths (a
  width follows its column's id). The positional array is DERIVED at read
  time from the map + `columnOrder` (an absent key stands the 100 px
  default) — a documented JSON↔Yjs isomorphism exception, the same shape as
  the canvas `zIndex`. Writing: `fromJSON` zips the JSON array with
  `columnOrder` into the map; the insert transaction seeds the caller's
  `columnWidths` (a positional creation hint, like `cols`) keyed by the
  generated column ids; the commands issue point `map.set`/`map.delete`.
- **An UNATTACHED Y.Map lies about its own state (yjs 13.6).** Before a
  type is attached to a `Y.Doc` (via `set` on an attached ancestor or
  `blocks.set(id, yblock)`), reads of it return nothing and `size` reports 0:
  `yblock.get("attrs")` right after `yblock.set("attrs", m)` is `undefined`,
  and a freshly built `Y.Map`'s `.size` is 0 even after `.set`. So the write
  path (layout `writeBlock` / `writeNewBlock`) keeps a LOCAL reference to
  the attrs map it just created (never reads it back through the block), and
  decides "is the width array present?" by counting the PLAIN input entries,
  not the map's `size`. Reads on an unattached map also log the misleading
  "Invalid access: Add Yjs type to a document before reading data" warning.
- **`InsertBlockArgs` stays non-distributive (core types).**
  The table's `cols` creation hint is branched with `[T] extends ["table"]`.
  A bare `T extends "table"` makes the conditional type distribute over a
  union type argument (e.g. `"paragraph" | "list-item" | "code"`), collapsing
  `insertBlock(kind, attrs)` into per-member tuples whose first element is a
  single literal — so a union `kind` no longer matches any member and the
  call stops type-checking. The non-distributive form keeps the union as one
  tuple with `type: T` (the full union), as before.
- **Short table rows are a valid CRDT race residue (core).**
  A row created before a concurrent column insert keeps its cell set (the
  other peer's `insertTableColumn` never sees the new row), so after the
  merge the row holds fewer cells than `columnOrder`. A row can never hold
  MORE than `columnOrder` (a cell only ever exists for a column that was in
  the creating peer's `columnOrder`). The strict validator tolerates the
  shortage and rejects overfull; the positional `columnId`-matches-position
  check runs only on full rows; the column ops (remove/move/duplicate/clear/
  color) SKIP a row's missing cell instead of throwing, and the read/UI stand
  the existing cells (a ragged row — the tolerated stand).
- **The database `rowOrder` read deduplicates (core).** A
  `moveRow` is a delete + reinsert of one id in the rowOrder Y.Array; two
  concurrent moves of the same row coalesce the deletes but keep BOTH
  re-inserts (the raw array holds the id twice). The read path
  (`readBlock`) runs `dedupeOrder` (first occurrence) over the dangling-
  filter: the raw CRDT order is deterministic on every peer (concurrent
  inserts order by client id), so the single surviving position is the
  SAME on all peers and their `toJSON()` are byte-equal. The raw array
  keeps the duplicate (CRDT residue, exactly as the children race keeps
  dangling/duplicate ids — the raw layer is never rewritten); the strict
  validator still rejects a duplicate in the JSON (a well-formed writer —
  i.e. the read path — never writes one). `removeRow`/`moveRow` operate
  on the first occurrence (`indexOf`); a later duplicate of a removed row
  dangles and the read's `hasCells` filter drops it.
- **The column deletion's soft-delete stands in the bridge.** The undo stack's
  column-deletion inverse used to be a bare `createColumn` (the values
  were destroyed by the bridge's `deleteColumn` — the undo restored the
  schema only, the cells stood `undefined`). The consumer's `deleteColumn`
  stands the soft-delete posture: the reference bridge moves the column to
  the table's `detachedColumns` (the `position` preserved at the deletion)
  and the cell values STAY in the rows' objects (invisible without the
  schema) — so the `restoreDeletedColumn` re-inserts the schema at the
  preserved position and stands no row write: the restore covers every row
  and the foreign edits of the other columns are untouched; the restore
  stands a no-op over the live column (idempotent). The deletion enters the
  undo stack only when the negotiated `columnRestore` capability stands (its
  absence = the consumer's deletion is destructive = not undoable — the same
  stand as the row removal without the `rowRestore`). Pinned by
  `database-bridge-schema.test.ts` (the column lifecycle: the delete over
  the detached stand → the restore → the no-op over the live column, the
  `field.created` / `field.updated` / `field.deleted` / `field.restored`
  events + the position's re-derivation) +
  `database-bridge-row-restore.test.ts` (the failed mixed patch's
  no-partial-apply).
- **The update undo inverse patch stands the edited keys only.**
  The `useDatabaseTable` updateRow's inverse used to send the FULL old row
  (`{ ...oldCells }`): a remote edit of another cell landed after the
  local operation stood clobbered by the undo (the full object is a
  replace-over-merge for the cells the local op did not touch). The
  inverse stands the pre-operation value of the EDITED keys only (the
  absent-before key over the explicit null — the merge's removal stand;
  the `updateRows` batch inverse already stood key-scoped). The
  same-cell conflict policy: the undo stands the NEWEST write (the local
  pre-operation value over a remote edit of the same cell landed since);
  a row version / the expected-value check is the consumer backend's
  concern (the contract stays patch-based).
- **The insert undo inverse follows the identity cell.**
  The row id is bridge-assigned, and the redo's re-insert
  stands a FRESH id (a backend that always assigns new ids — the memory
  bridge's counter only grows). The insert op's inverse addresses the
  row through a mutable identity cell (`let`) that the forward updates
  after every re-insert: a closure over the ORIGINAL id made the second
  undo target a vanished row (the bridge's unknown-row error, the
  redo-created row orphaned, the op dropped from the stack). The
  row-link cells of the other tables reference the id by value — a
  re-insert over a fresh id stands their dead-row stand (the display's
  empty stand); the links are other tables' data, not the hook's to
  rewrite.
- **The move undo inverse stands the pre-move successor, not the
  predecessor.** The batch's `move` op
  inserts the row BEFORE the given row (null = the tail), so the undo's
  anchor for the original seat is the row's pre-move SUCCESSOR — the
  former code took the predecessor (`backBefore = original[from-1]`),
  so an undo of "b to the end" over [a,b,c] stood [b,a,c] instead of
  [a,b,c], and a first row's undo used null (the end) instead of the
  head. The inverse resolves the anchor AT THE UNDO'S TIME over the
  refetched state: the first survivor among the pre-move successors
  (a successor a peer removed slides to the next survivor), null = the
  end when none survive (the formerly-last row's stand).
- **The undo/redo stacks stand per (bridge, tableId).** The stacks lived for the whole hook and the op
  closures captured the (bridge, tableId) of the op's moment: a relink
  of the block to another table kept the previous table's history
  available, and the undo targeted the HIDDEN previous table. The render
  resets both stacks when the (bridge, tableId) identity changes (the
  `canUndo`/`canRedo` stand correct over the relink's render itself);
  a previous table's op that resolves AFTER the relink (the in-flight
  stand) is dropped — `pushUndo` takes the op's captured identity and
  compares it to the current one (`historyRef`): a mismatch stands no
  entry. The committed change of the in-flight op keeps (it was applied
  to the previous table — the undo simply does not reach it).
- **react-ui store reference-stability is the re-render contract.** The
  per-instance zustand store is a projection of one core `Doc`; on each
  `onChange` it diffs only `change.blockIds` and keeps a block's object
  reference when its JSON is unchanged, so `useBlock(id)` re-renders only
  changed blocks. The seed (`toJSON`) and the diff (`getBlock`) must stay
  on the same reader path (`readBlock`) or the diff is meaningless. Do not
  let a hook read text via `doc.getText` (bypasses the store and the
  stability guarantee); read runs through the store. `selection` and
  `presence` are separate slices so caret/awareness moves never re-render
  blocks. `createEditorStore`/store types are internal — not part of the
  public API (exported only for tests via relative import).
- Migration md/html → v1 is a **separate one-shot task** (Node script that
  imports the package), not a package feature; content source of truth is
  markdown/html in a git repo, not the old Yjs docs in Postgres.
- `bookmark`, `attachment`, canvas, and rich-text database cells are v2+ —
  do not design v1 for them.
- **An editor-level context must reach EVERY render layer that hosts the
  input's surface.** A context provided only at the top never reaches the
  input's layer over a separate render subtree, so the feature (the `@`
  mention's trigger) silently no-ops there. Wire the provider's hook +
  the `Context.Provider` + the `{…menuNode}` in the layer that mounts the
  input (a new render layer stands the same wire's duty). The `./motion`
  subpath / `MotionEditor` stand is removed — the page view IS the motion
  row layer.
- **A trigger that commits its own trigger character must
  `event.preventDefault()`** (the `@` mention trigger):
  the editor commits the character itself (one undo step), and without the
  preventDefault the browser's default insertion ALSO inserts it — the text
  stands the character twice (`@@`), and the picker's live derivation reads
  the wrong query. The slash `/` trigger has the same guard.
- **`changeBlockType` is the FOURTH mutation path that must keep the
  surface's `zIndex` dense**:
  the command replaces the block's attrs whole, so a `shape → paragraph`
  transition DROPS the `zIndex` (a gap) and a `divider → shape` transition
  (both types are allowed under a surface) leaves a MIXED indexed /
  unindexed set — the engine's own command produces data the strict
  validator rejects. All four paths — `insertBlock` (max + 1), `moveBlock`
  / `removeBlock` (the re-densify), and `changeBlockType` — call
  `refreshSurfaceZIndex` inside their `localTransact` when the parent is a
  surface (the reconcile stands in the SAME transact as the type change).
- **The connector-tool's draw stand target excludes the connector's own
  wrapper** (`standItemAt`):
  since the line renders INSIDE its own `docblocks/canvas-item` wrapper
  (the per-line SVG, the z-order's paint stand), a press on the line's hit
  band (`[data-connector-hit]`) resolves the wrapper's `data-block-id` to
  the CONNECTOR itself — a phantom stand (the connector carries no box;
  `connectorPressStand` over a geometry-less block anchors synthetically).
  The stand lookup must return `null` for a wrapper containing the hit path,
  so the band falls to the port pick / the free stand (the pre-wrapper
  contract). The same lookup stands BOTH the press and the release paths.
  Related: the connector's hit branch in `CanvasView.onPointerDown` runs
  BEFORE the generic canvas-item branch, and the line's press is
  capture-less (no `beginMove`, no `setPointerCapture`) — a capture would
  retarget the dblclick to the container and kill the label's inline edit.
- **Undo/redo re-seat the DOM selection for a step whose inverse remounts
  the block (the type swap).** The core's selection view restores the local
  doc selection from the step's pre-gesture snapshot natively; what the
  remount takes is the DOM caret and focus (the old element dies). The
  editor's undo/redo hotkey re-seats over the structural gestures' remount
  survivor watch (`reseatHistorySelection` over `restoreSelectionIn`): a
  text-only step is a no-op stand (the first attempt finds the seat already
  in the live element), a cross-block restored range reduces to a caret at
  the range's end (a cross-boundary DOM selection cannot stand from one
  inner), a non-text selection stands no seat. `isSurvivorInner` must
  accept the motion view's list-item shape — the motion view's `li` stands
  directly under the row (the nesting is the indent data, no native list
  wrapper), so the list-group-parent check never matched the redo
  survivor (the paragraph → list-item direction gave up at the 600 ms
  watch deadline); the base view's exit-clone ambiguity is the
  candidate-count check's stand (two candidates → wait → the clone
  unmounts → the survivor stands).
- **A `files` whitelist defeats `.npmignore` (packaging).**
  When a package declares a `files` array, npm uses it as a whitelist and
  IGNORES `.npmignore` entirely — so the react-ui build intermediate
  `dist/.tmp/ui-layer.css` (the tailwind layer before `assemble-styles` folds
  it into `dist/styles.css`) shipped in the published tarball. The fix is a
  negation entry in `files` itself (`"dist", "!dist/.tmp", "theme.css"`); an
  `.npmignore` with `dist/.tmp/` has no effect. The packaging gate
  (`test/packaging/packaging.test.mjs`) pins the absence of `dist/.tmp` in
  the packed archive.
- **The self-hosted fonts' license ships with the fonts (packaging).** The six bundled families (Inter, JetBrains Mono, Lora,
  Open Sans, PT Sans, PT Serif) are all SIL OFL 1.1. The license text lives in
  `packages/react-ui/fonts/OFL.txt`; the build's `assemble-styles` step copies
  the whole `fonts/` dir to `dist/fonts/` (minus the build-input
  `shape-fonts.css`), so `OFL.txt` lands at `dist/fonts/OFL.txt` in the
  tarball next to the woff2. The react-ui README's Fonts section names the
  families and points at `dist/fonts/OFL.txt`.
- **A published tarball carries its OWN LICENSE, not the monorepo root's.** `npm pack` includes the package-root
  `README` / `LICENSE` / `CHANGELOG` automatically (independent of `files`),
  but only the ones at the PACKAGE root — the monorepo root `LICENSE` is not
  included. `docblocks-core` shipped with no README and no LICENSE (the dry-run
  tarball was only `dist/` + `package.json`); `docblocks-react-ui` shipped a
  README but no LICENSE. Each workspace package now carries its own `LICENSE`
  (a copy of the root MIT) and `docblocks-core` a `README.md`, so every
  published tarball carries its license + readme. The packaging gate pins the
  presence of `README.md` + `LICENSE` in both archives.
- **`renderers.test.tsx`'s StrictMode text-seed flake (load-induced).** The "a type without a consumer renderer keeps its
  built-in" test asserts the paragraph's rendered text synchronously
  after `render` over the imperative text DOM's mount seed
  (`text-inner`'s `useLayoutEffect`), inside a `<StrictMode>`. Under a
  loaded machine (load avg ~11/16 cores) the run flakes as a
  `'' === 'hello'` mismatch (~25–30% of isolated runs at that load).
  The isolated re-run is the clean baseline (the load-flake's class);
  the root cause is a StrictMode double-effect over the imperative seed.
- **The standalone's surfaces stand the `--docblocks-*` token scope
  themselves.** The `--docblocks-*` mapping (light + dark)
  is declared on the editor root's selector
  (`[data-slot="docblocks/editor"]`) over the shipped CSS — a deliberate
  stand (a `:root` mapping would pin the light's values and never follow
  the `.dark` flip of the standard inputs). A package component rendered
  OUTSIDE a document (the standalone's `DatabaseTable` over the
  consumer's page) has no such ancestor: every `--docblocks-*`-driven
  utility over the grid (the borders, the paddings, the row's heights)
  stands unresolved (the border's color stands `currentColor`, the
  paddings stand absent — the unstyled's look). The `DatabaseTable` wraps the grid in
  its own root carrying the `data-slot="docblocks/editor"` attribute
  (the mapping's anchor; the `dark` class over an ancestor still stands
  the dark's set; the `readOnly` sets the root's `data-readonly`, the
  page mode's `user-select`'s suppression parity). The e2e's pin
  (`tables-section.spec.ts`): the computed custom properties resolve
  over the standalone's root (a real browser's `getComputedStyle`).
  Any FUTURE standalone surface over the `--docblocks-*` utilities
  stands the same anchor.
- **The editor's cross-drag must not suppress the mousedown's default
  over a press while the focus stands in an embedded iframe.**
  The editor is the selection's SOLE writer (the cross-drag's mousedown
  default's suppression stands that — the caret's seat + the focus's move
  come over the mousedown's default). But when the document's focus stands
  IN an embedded iframe (the embed's iframe), the mousedown's default's
  REAL work is the browser's focus move OUT of the frame — and that is
  the editor's document's own focus. Suppressing it leaves the editor's
  document UNFOCUSED: the session's caret's seat (`setBaseAndExtent`)
  stands over the unfocused document (no visible caret, the keys' no-
  stand), and only a double-click (the detail's tear-down, which lets the
  default stand) recovers it (a single press over a text inner after the
  iframe's click then does nothing). The stand: the
  cross-drag's mousedown (and the triple's capture) checks
  `document.activeElement instanceof HTMLIFrameElement` and, when true,
  TEARS the session down + lets the default stand (the browser's native
  focus move + caret's seat). The e2e's pin (`embed.spec.ts`'s
  "a text's press after the iframe's focus…"): the iframe's click focuses
  the frame, a single press over a text inner stands the focus's move out
  of the frame (the activeElement stands the inner, the caret stands, the
  type's reach lands).
- **The playground's relay rooms persist — the debug's debris stands over
  the reloads.** The relay's (the `:5199`) rooms keep the
  docs' state in memory over the dev server's lifetime: a debug's input
  (a typed text, a mark's apply) reaches the persisted room and STANDS
  over every next load of the same room (the `doc-1`'s default room). A
  representative case: a legacy trailing-`\n`'s contamination (the old
  Enter's bug, before its fix) stood over the `doc-1`'s blocks (7–31
  trailing breaks) — and the symptom ("select text + the code's mark →
  the empty lines appear") was NOT the mark's insert (the mark's toggle
  is byte-stable over the data and the DOM — the in-place re-render
  stands no insert), but the LEGACY DATA: the empty lines stand in the
  data and render from the load; the mark's toggle only makes the
  block's rendering canonical (the lines "appear" the moment the
  attention stands on the block). The stand: a diagnosis of the
  "the formatting's bug's recurrence" over the playground FIRST checks
  the room's data (the `toJSON`'s trailing-`\n`'s scan) and the served
  dist's freshness — before the code's paths. A contaminated room is
  cleaned over the doc API (a single transact over the trailing breaks'
  deletes; the code's blocks' fixture's trailing break stands kept).
- **The Y.Text's `format(start, length)` — the second argument is the
  LENGTH, not the range's end.** A mark command that passes the range's
  `to` as the length (`content.format(from, to, …)`) corrupts the text:
  over a range whose `from + to > text.length` the Yjs
  extended the text WITH LINE BREAKS over the overhang (the Quill's
  "the editor always ends with a newline" — the `format`'s tail's
  `length > 0` stand inserts the `'\n'.repeat(length)`): a mark's toggle
  over the second word of a two-word block grew the text with four
  trailing breaks (the ghost lines' REAL source). The stand: the length is `to - from` (the marks's
  commands' pin), the non-exclusive's path stood the span's `length`
  (the `exclusiveFreeSpans`'s parity). The tests' blind spot: the
  ranges stood `from + to <= length` (the 8..12 over the 20's text —
  the zero's overhang), so the corruption was invisible; the regression
  pins stand the tail ranges (the marks's test's "the length contract"
  - the toggle-off's stand). A RECURRING symptom ("the formatting's
    bug") over a tail selection = check the `to - from`'s contract over
    every `format`-style call (the Yjs API family: `insert(index, text)`,
    `delete(index, length)`, `format(index, length, attrs)` — all the
    length's argument).
- **The `TouchEvent`'s global — absent in the touch-less Safari.** A desktop Safari (macOS, no touch device) stands no
  `TouchEvent`'s global at all — an `event instanceof TouchEvent` over
  the drag's callbacks (the framer's `onDrag`/`onDragEnd`'s PanEvent —
  the mouse's events) throws a `ReferenceError: Can't find variable:
TouchEvent` over EVERY move (the blocks' drag-reorder's breakage; the
  Chrome stands the global over any platform). The stand: the event's kind
  is duck-typed over the own property (`"changedTouches" in event` —
  the motion's utils's `pointerYOf`'s pin) — never a global's `instanceof`
  over the touch's types (a `touchstart`'s handler and the like the
  same way). jsdom DOES stand the `TouchEvent` (the unit's tests stand
  the no-global's environment over the node's pragma — the
  motion-utils's test).
- **The nested contenteditable's programmatic `focus()` — the webkit
  (the span model) keeps the outer's active element.** Over the shared
  page's editable, the block's inners
  are nested editables; a programmatic `inner.focus()` while the page's
  container holds the focus moves NO active element in the webkit (the
  minimal probe: the outer's `focus()` + the inner's `focus()` stand the
  outer as the active's element; a REAL mousedown's default focuses the
  inner — the native gesture is the only path). The chromium / the
  firefox stand the programmatic's path. The stand: the product's keys
  never require the inner's active element — the container-level
  dispatch (the page-surface's `usePageSurfaceDispatch`) resolves the
  active block from the live DOM's selection's anchor and routes the
  key to the block's handler (the `caretIn`'s e2e's assertion's pin:
  the active element is the page's container, the caret is read from
  the selection's range). A follow-up consequence: the triple press's
  whole-block select (the cross-drag's triple's listener) suppresses
  the mousedown's default (the browser's visual-line select) and sets
  the selection over the block's whole text — the focus stays in the
  container (the programmatic's focus stands no there). A VISIBLE
  consequence: the container's focus over the click's seat draws the
  browser's DEFAULT AUTO RING over the whole column (the `:focus-
visible`'s heuristic flags it — the mousedown's default's
  suppression makes the focus's keyboard-like; the ring's color is
  the theme's — over the dark's theme it stands white). The stand:
  `styles.css` suppresses the `outline` over the page's container's
  `:focus` (the editor's root's rule's parity — the focus's PARK's
  contract: the ring's suppression, the focus's presence).
- **The in-block range's Delete / Backspace — the command's path, never
  the native's.** With the focus standing in the container
  (the triple press's stand, the span model) and a non-collapsed range
  over the block's text, the browser's native range deletion runs in
  the container's context: the webkit's nested line-deletion MUTATES
  THE CONTAINER'S DOM (the inner's row is removed from the page's
  container, the doc stands untouched, the inner stays unmounted until
  the next store rebuild — the mermaid's triple-clear's breakage over
  the webkit; a minimal probe over a plain
  outer/inner pair stands the inner intact — the app's inner carries
  the line-anchor's `contenteditable=false` span the selection's tail
  touches, the degenerate selection's trigger). The stand: the
  input-safety's `onKeydown` handles Delete / Backspace over a
  non-collapsed in-block range itself (the range's endpoints' flat
  offsets over the `caretOffsetIn`, the min/max's order, one
  `doc.deleteText`, the caret's re-seat at the range's start over the
  `restoreSelection`) — the default is prevented, the native never
  runs (the chromium's former native-in-inner + the input diff's path
  stands replaced by the command — the same result, one DOM diff less,
  the engine's parity). The cross-block ranges keep the cross-range
  keys' path (the core's selection's stand).
- **The empty cell's activation layer — the Backspace's no-op.**
  The empty cell's activation layer (`CellActivation`
  — the local contenteditable over the empty cell, the first input's
  materialization) is a nested editable over the shared page's
  ancestor; the webkit's native line-backspace over it (the empty
  layer, nothing to delete) crosses the editable boundary: the focus
  moves to the page's container (the active's element's slot stands
  `docblocks/page`, the anchor over the block's wrapper) and the NEXT
  input lands over the container's position — the input's guard
  (the container-caret's suppression) swallows the character, the
  paragraph never materializes (the table-ux's cell activation's
  breakage over the webkit). The stand: the
  layer's `onKeyDown` suppresses the Backspace (the no-op's parity
  over the cell's content layer — the `inCell`'s offset-0's
  suppression): nothing to delete, the native's cross-boundary's
  stand stands no.
- **The firefox's stale SVG layout rect over the 1x1 overflow svg.** The connector's line renders over the 1x1
  overflow-visible svg (the webkit's hit-test's pin — the hit path
  stands the bbox-sized svg of its own); the connect badge (the
  endpoint drag's snap indicator, the `data-connector-snap-badge`)
  lives over the same svg. Over the firefox, the svg's element's
  layout rect goes STALE while the attributes stand current: the
  circle's `cx` / `cy` stand the final's port point (the session's
  tracking is exact — 16 pointer moves, the last's snap over the east
  port), the `getBoundingClientRect()` stands the mid-drag's position
  for 2+ seconds (the forced reflow returns the stale layout box —
  the element's box is not invalidated over the attribute's change,
  the 1x1 overflow's context). The chromium / the webkit flush the
  rect. The stand: the e2e asserts the badge over the firefox on the
  circle's own geometry attributes (the world's coordinates, the
  `cx` / `cy`'s read) — the layout rect's assertion stands the
  chromium / the webkit (the engine's stand, the test's
  `test.info().project.name`'s gate).
- **The in-process relay's port — the collision over the dual-stack
  bind.** A spec that hard-codes a preferred port (e.g. 1234) can
  collide: a local service over the IPv4 loopback (`127.0.0.1:1234`) — the
  node's
  `server.listen(1234)` binds the dual-stack's `:::1234` (the IPv6's
  half) WITHOUT the `EADDRINUSE` (the IPv4's half is the other
  service's) — a SILENT split-brain: the node's own `ws` client
  connects (the `localhost`'s resolution takes the `::1`), the
  chromium's browser connects (the happy-eyeballs' `::1`'s
  preference), the firefox's browser FAILS (the `127.0.0.1`'s
  half — the other service's Express door, the upgrade's 200 over
  the WS's handshake, the `disconnected`'s stand over the whole
  settle). The `nc -z`'s probe stands "succeeded" over either half —
  the split is invisible there. The stand: the spec listens over the
  OS-assigned port (the `listen(0)` — the pane's URL is built from
  the RESOLVED port either way, the preferred constant's value stood
  no). The general rule: an e2e's in-process server stands the
  OS-assigned port, never a "known free" constant (a local service
  over the IPv4 loopback is a standing machine state).
- **The firefox's `scrollbar-width`'s computed + the empty
  contenteditable's zero height.** Two firefox's
  rendering's pins: (1) the `getComputedStyle(el).scrollbarWidth`
  stands `"none"` even when the element specifies
  `scrollbar-width: thin` and scrolls (the bare page's probe: the
  scrollable and the non-scrollable stand the same `"none"` — the
  engine does not serialize the property) — the thin scrollbar's
  assertion stands the chromium's project only; (2) an EMPTY
  `contenteditable` collapses to the zero's height box
  (`getBoundingClientRect().height === 0`, the `toBeVisible()`'s
  red) — the canvas's shape-text's edit's inner stands
  `min-h-[1em]` (the Tailwind's arbitrary value; the `min-h-(1em)`
  stands no CSS in the build).
- **The drag's release — the click over the framer's `onDragEnd`.** The browser fires the drag's release's click (the
  down and the up share the gutter handle) BEFORE framer delivers
  `onDragEnd` — a click guard installed at the end misses the click
  (the gutter's click handler stands a residual blocks selection —
  the row's highlight — and the click's default would collapse the
  document's selection to the drop point). The guard arms at the
  drag's START (a `window` capture `click` with `once` + the 2 s
  timeout's clear): it stands the `moved` flag (framer's `onDrag`
  fired — a plain click lets through) and the target (a release over
  a text inner is not suppressed — the native click's caret seat is
  the user's drop). The release over the drag's non-editable chrome
  (the handle is INSIDE the shared page editable) also collapses the
  selection to the page container at the pointerup's dispatch (before
  the JS's handlers — the pointerup's `preventDefault` stands no),
  and the container's reseat then seats the caret at the nearest
  block's start (the "the caret's jump to the first block"). The
  stand: the drag's session captures the user's text seat at the
  drag's start and restores it SYNCHRONOUSLY at the release (the
  frame-deferred restore raced the reseat — the reseat's frame stood
  first and the restore's live-seat guard mistook it for the user's
  drop; synchronous, the restore precedes the release's native click
  seat — a drop over a text inner still wins, the click's seat is
  the newer one) — `use-motion-drag.ts` (`onRowDragStart` /
  `onRowDragEnd` over `preDragSeatRef`). The no-seat release keeps
  the root's focus park (the undo / redo's reach).

- **The table's row drag must not transform the `<tr>`.**
  `tr` is not a CSS transformable element (CSS Transforms L1: the
  transformable HTML elements are the block-level / inline-block /
  flex / grid / table-caption — the `td` / `th` are, the `tr` / `tbody`
  / `col` are NOT). Chromium and the Playwright WebKit apply the `tr`
  transform anyway; the spec-conformant behavior is the ignored
  transform (Safari class) — the preview died there (the handle
  followed the pointer, the rows did not move). The row drag's dy
  applies over the row's CELLS (`TableCell`'s `rowDy`, the composed
  `translate(dx, dy)` with the column drag's dx) — `TableRow.tsx`
  carries no transform. The dragged cell also reads as the card
  (`--docblocks-table-drag-background` = `var(--card)` + the
  `--docblocks-table-drag-shadow`): the empty table's borders-only
  cells do not read as the moving column (the border-collapsed
  engine's repaint over the transformed cell drops the borders).
  The dragged cell's `boxShadow` therefore carries BOTH the elevation
  and an inset `--docblocks-table-border-*` outline. The dragged handle
  suppresses its left/top transition while the stationary handles keep
  it; the at-rest positional transition stays for resize geometry.
- **The read-only empty table cell collapses to the padding's height.** The edit's empty cell renders the activation layer
  (the empty contenteditable ≈ one line's height), the read-only one
  rendered nothing → the view's row = the cell's padding only (9 px
  vs the edit's 51 px). The view's placeholder (`[data-slot=
"docblocks/cell-empty"]`, the zero-width space over the
  `whitespace-pre-wrap` — one line's stand, the activation's margin
  parity) keeps the edit's minimum row height. The zero-width space
  is the line's anchor (the same character as the text's trailing
  line-anchor).

- **A filtered-out inserted row's edit commits before its transient
  unmount.** The grid's pending-row dismissal first closes the cell's
  edit session, then clears the pending id on the next timer tick (the
  cell's existing teardown effect commits the draft). Clearing both in
  one React batch unmounts the editor before that effect and loses the
  input. The timer carries the row id so a stale dismissal cannot clear
  a newer insert; filtered snapshots preserve the pending row's receipt
  revision for CAS.
- **The chromium-linux's native document-level undo reaches the
  contenteditable even over the body's focus** (the browser's own editing
  session's undo — a Ctrl+Z pressed outside the editor reverts the last
  text input and commits it to the CRDT over the DOM diff; the macos's
  chromium stands no such undo). The e2e's mod-z scope pin stands the
  darwin's runs only; no document-level stray-Ctrl+Z guard exists (no
  preventDefault over the editor's outside).
- **The page view stands a single shared contenteditable — the
  cross-block selection is native, no overlay.** The WebKit family's
  clamp (the selection's serialization + the far endpoint's read-back
  stand inside the anchor's editable, the rendered highlight does not
  cross the boundary) applies only between the nested/sibling inners (the
  table cell's mini-doc, the materialized embed's editable); over the
  shared page editable the native highlight crosses the blocks'
  boundaries natively over every engine. The former per-block inners'
  `CrossSelectionOverlay` (`data-slot="docblocks/selection-segment"`
  boxes) was removed with them — the e2e's `cross-selection.spec.ts`
  pins the segments' ABSENCE. `Selection.toString()` clamps over EVERY
  engine (no discriminator) and stays the serialization's stand.
- **Ctrl/Meta+A degenerate over the nested editables (the Chromium's
  stand: a collapsed caret at the document's end, not the full
  selection).** The page's per-block nested contenteditables break the
  browser's own select-all, so `use-editing`'s keydown handler intercepts
  Ctrl/Meta+A and seats the whole-document selection itself (the first
  text block's start → the last text block's end, the cross range the
  copy/paste/delete's cross paths stand over). It skips form controls
  (their own select-all's stand) and the canvas view (its own keys' stand);
  over a text-less page it is a no-op (nothing to select).
- **A shift+click over the page must NOT suppress the mousedown's
  default.** The cross-drag session's mousedown handler suppresses the
  default to make the editor the selection's sole writer (the caret's
  seat + the focus's move come from the mousedown's default). But a
  SHIFT+click is the browser's native selection-EXTENSION gesture —
  suppressing its default kills the extension (the anchor + the shifted
  point never merge into a selection) and lets the focus fall to the
  document body. The handler therefore checks `event.shiftKey` and, when
  set, tears the session down and lets the default stand so the browser
  performs the native extension across the blocks.
- **A cross-block paste over the full document previously wiped the
  document.** The cross-block paste path (`input-safety.ts`) deletes the
  selected range first and materializes the payload at the seam the
  delete left. When the range spans the WHOLE document, `deleteTextRange`
  returns no seam (there is no surviving block to host the seam) and the
  old code dropped the paste payload — clearing the document of all
  blocks with no undo restore and an unplaceable caret. Now, when the
  selection's delete consumes the whole document and no seam remains, a
  fresh empty paragraph is inserted at the root as the paste seat and the
  payload materializes into it (one transaction / one undo step); a
  whitespace-only full paste leaves the editable empty seat. Partial
  cross-range pastes are unchanged.
- **The editor's backward cross seat flips the DOM's anchor identity.**
  `applyDomSelection` seats the cross-boundary range as one document-ordered
  Range over `addRange` (the engines' `setBaseAndExtent`/`extend` cannot put
  an endpoint in another editable — the webkit clamps it). The browser's
  anchor READ-BACK then stands the range's START (the far end), not the
  writer's base (the gesture's anchor / the user's fixed end). Any gesture
  that continues from the DOM's anchor (a shift+arrow chain re-basing the
  selection) then moves the WRONG end and, on the second press, re-bases
  the range onto the fixed end — a collapse (the selection's wipe). The
  stand: (1) `applyDomSelection` records a writer's anchor hint (the
  intended anchor = the base, the range's end, over the seat's endpoints)
  and `mapDomSelection` honors it over the exact-match seat (the view's
  `reverse` stand); (2) the continuation's extension reads the moving end
  from the VIEW (`reverse ? from : to` — the user's anchor's opposite),
  never from the DOM's focus/anchor read-back; (3) the block handler
  (`use-block-keyboard`) skips the cross-block range's shift arrows (the
  page-level cross-range keys own them) — its edge check over the clamped
  DOM focus would re-base the range over the far end.
- **`"content" in block` is NOT the text-block's test over the empty
  block.** The JSON omits the `content` field when a text block is empty
  (the field's presence is read-path lazy), so a guard like
  `!("content" in block)` silently rejects empty paragraphs — the
  cross-block's vertical extension then refused to cross them (the
  chain's stall). The text-capability's test is the registry's flag
  (`BLOCK_REGISTRY[block.type]?.content`); the content's READ is the
  `"content" in block ? block.content ?? [] : []` ternary (the narrowing's
  stand).
- **`scrollIntoView` stands over the Element's only — the Text node has
  no `scrollIntoView`.** `Node.prototype.scrollIntoView` does not exist in
  the engines (it is on `Element.prototype`), so a `node.scrollIntoView?.()`
  over a text node is a SILENT no-op (the optional chain swallows the
  undefined). The editor-owned caret seats (the Ctrl+Home/End's document's
  edges) resolve the scroll's target to the Element (the text node's
  `parentElement`) before the call — otherwise the programmatic seat (no
  native scroll) leaves the consumer-owned scroller standing and the
  caret's off-view.
- **The Chromium's Ctrl+Home degenerates over the page's nested
  editables** (the caret stands no move — the outer editable's content
  start stands the attributes' island's position, not the first text
  block; the Ctrl+End's native stand works but is the page's, not the
  document's). `use-editing` intercepts Ctrl/Meta+Home/End (over the
  read-only guard, like the select-all) and seats the caret over the
  document's edges itself (the first text block's start / the last's end,
  the selection's collapse to the edge's stand) + the caret's scroll (the
  consumer's scroller's stand — the editor is not the scroller).
- **Playwright's `.click()` actionability retry re-presses the trigger
  over the load — the non-modal menu's toggle closes it.** The verified
  press's loop (the `receivesPointerEvents` check's fail over the closed
  content's exit ghost / the popper's entry's reposition) waits a few
  seconds and presses again; a second press landed on a Radix menu's
  trigger is a TOGGLE (the whole menu closes — the sub with its content
  unmounts). The table's Background sub's swatch's e2e path stands the
  `click({ force: true })` over the trigger and the swatch (one press,
  one state hop; the force's box stands the current's center over the
  press's moment) — the plain's verified click stood the 3–6 s's
  double-press red class.
- **The portaled Radix sub's content stands the menu's content's
  DOM descendant (not the body's portal) — but the closed menu's content
  lingers over the exit (the Radix presence's unmount stands async,
  load-dependent).** A page-scoped locator over the sub's swatches
  (`[data-slot="docblocks/table-color-palette"]`) resolves to the ghost's
  twin + the open's one (the strict mode's violation); the scoped locator
  stands the open's menu's element (`rowMenu` / the `colMenu`'s
  `[data-state="open"]` pin) + the palette's `[data-state="open"]`.
- **The Radix menu's roving focus does not step the palette's plain
  buttons** (the `ColorSwatches`'s buttons stand no `role="menuitem"`):
  the keyboard's sub's open seats the focus over the sub's content
  element, and the arrows stand no travel over the swatches. The
  swatch's keyboard selection is a no-op stand — the e2e stands the
  pointer's press (the force's single press over the current's center).

- **A press over a non-editable island stands no caret session**: the
  cross-drag's session seats the selection from the pointer position and
  focuses the editable on its release — over a mention chip (or another
  `contenteditable="false"` island inside the text) that seats the caret
  on the chip's line and pulls the scroll port there, away from the
  pressed point. `use-cross-drag`'s press guard skips the island unless a
  self-contained editable stands inside it (a table cell's inner, the
  empty cell's activation layer).
- **An undefined CSS variable inside `color-mix()` invalidates the whole
  declaration** (the computed-value time failure resolves to
  `currentcolor`): the cover tint's border read
  `var(--docblocks-cover-tint-color)` before the average color's async
  resolve and flashed the text color (the dark theme's near-white) as
  the frame's border. The variable's fallback (`var(--x, var(--border))`)
  keeps the plain border over the pending window.
