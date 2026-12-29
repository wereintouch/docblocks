# docblocks-core

## 0.20.0

### Minor Changes

- 7bad436: Add user mentions, configurable ratings, URL, email and phone database columns. Table views can save a summary per column and calculate it across the full filtered result, including rows beyond the first page. Bridges can provide these results through the optional `columnSummariesV1` capability.

## 0.19.3

### Patch Changes

- 32797c3: Add canvas image placement, bold labels, adjustable title sizes, linked text fragments and right-button panning. Make connector bends accessible over container borders and provide direct controls for labels and two-ended arrows. The new label attributes are optional in JSON v1.

## 0.19.2

### Patch Changes

- 63c4c2e: Persist the selected view and board settings of linked database blocks in the document. Document editors can switch between the common table view and an independent block view. Personal views and named view saves are available only in the standalone table.

## 0.19.1

### Patch Changes

- 8b36fc9: Preserve concurrently inserted table columns, widths and cell content when a peer removes the last known column. If someone typed into the resulting paragraph, it stays editable alongside the surviving table. Reject foreign column IDs on sparse rows before writing. Notify canvas observers when a change to the surface order shifts a figure's derived z-index.

## 0.19.0

### Minor Changes

- eb1feff: `Doc.applyMaintenancePatches` now accepts filter-only repairs for linked database blocks. These repairs sync without adding a document undo step or clearing redo history. Canvas patch shapes and the JSON format are unchanged.

## 0.18.1

### Patch Changes

- 0c4f726: Raise the default incoming WebSocket message limit to 16 MiB. Reject oversized messages without applying them and close the connection before notifying the optional `onFrameTooLarge` callback. The optional `onInitialSync` callback distinguishes the first applied sync step2 on each connection from socket open and incremental updates. The wire format and offline buffer limit are unchanged.

## 0.18.0

### Minor Changes

- d5dc24f: Preserve incremental text edits based on binary snapshots that require legacy nesting or table span repairs. Use `loadDoc(base, updates)` to replay an archived update log before structural migration. Restore the reading order and indentation of nested text blocks independently of their IDs.

### Patch Changes

- 6a52fab: Keep tables reloadable when a row is inserted concurrently with column removal. Surviving cells keep their identity and content; undoing the removal can restore the hidden cells from binary state.
- 9f1408e: Reject invalid database sort patches before writing, and reject undeclared prototype-named object fields in strict validation while preserving them in lenient reads.
- ec690ba: Treat an empty attribute patch on an existing block without an attribute schema as a no-op.
- 5ca0e1b: Recover valid indent sequences on JSON import and binary reload after concurrent edits while preserving binary document history.
- cfb4a0a: Preserve opaque run boundaries and extension fields in JSON and binary snapshots while keeping text and marks compatible with existing binary readers.
- 8f4ce65: Respect projected block ownership when removing page segments and changing canvas z-order.
- 8d87a47: Fix `WsSyncProvider` replay for late subscribers so it includes only updates received over the connection, not local edits that have not been received back. Offline edits still flush on reconnect.
- 6a52fab: Validate initial table widths and cell placement before writing. Cross-cell deletions that cannot preserve table structure leave the text and undo history unchanged. Moving a block to its current position no longer sends an update.
- c36b05b: Address table columns by their visible positions after concurrent reorders, so column operations target the same cells the reader displays.

## 0.17.0

### Minor Changes

- 881a081: Align canvas editing to a world grid and repair existing off-grid canvas geometry and connector routes on editable entry. Add a synced, non-undoable maintenance patch API for geometry and connector routes.
- 3f8f1de: Add atomic insertion of populated native tables with merged cells, and use it for table paste and document import.

## 0.16.3

### Patch Changes

- c8f9be1: Reject invalid document IDs, creation dates and geometry patches before writing. Snapshot exports use deterministic key order for inline database rows and cells. Moving a row to its current position no longer sends an update or creates an undo step.
- 38e8181: Ignore zero-byte updates and empty Yjs diffs in `WsSyncProvider`. They no longer trigger a full document update when the socket reopens.

## 0.16.2

### Patch Changes

- d94481f: Preserve future block attributes during JSON and binary round trips. Concurrent first edits to distinct block attributes and independent changes to an existing rectangle now retain both writers’ changes.
- ad1d0db: Undo and redo now record the time of the operation in the same update as the content change. Empty text insertions validate marks, and failed initial WebSocket deliveries no longer leave a listener registered.
- d94481f: Reject table-cell span changes that overlap other cells or exceed the grid before modifying the document. Valid sparse tables, including merged cells imported from HTML, remain supported.

## 0.16.1

### Patch Changes

- a8acfd7: Reject frame moves whose attributes are incompatible with the destination page or surface before writing to the document.
- 3db68c1: Merge concurrent first column widths per column: the table's stored column widths stand in the canonical nested `attrs.columnWidths` identity map, eagerly allocated on table creation, import and type change (an empty map stands the attribute's absence — no attrs materialize in the JSON). Saved bytes that predate the map stand a shared top-level `tableWidths` aux map (keys are JSON `[tableId, columnId]` tuples): a mapless table writes marker + canonical mirror + aux entry in one transaction — the canonical map stays authoritative, and the aux entry covers the columns a lost concurrent map creation orphaned — while an eagerly mapped table stands the canonical map alone (no aux overhead, no stale fallback over an old client's removal); so two peers' independent first widths of a widthless or legacy table both survive the exchange, the reload and the undo, `removeBlockAttr` clears the width entries (the canonical container stands, and a widthless table's removal is a zero-update, zero-undo no-op), and an aux-only arrival or undo still reports the affected table. No key namespace is reserved on the block entry: an additive field of any shape survives the save. changeBlockType validates the document's id generator before the first write when the target type needs the column set. Table commands (insertBlock's column seed, insertTableColumn, insertTableRow, duplicate, split) obtain and validate every generated id before the first write — a reserved id rejects the whole command with the document untouched.
- 2f0eaea: Keep additive geometry fields of any value shape and opaque mark values with their container type across the load/save round trips (an array no longer flattens into a numerically-keyed object), and hand out deep-copied mark values so a snapshot's nested mutation can no longer reach the document's attribute store.
- 66bf4a6: Harden the move and z-order reads: moveBlock now rejects a stale owner `parent` field (the block absent from the named parent's children array) with a typed InvalidOperationError before any mutation instead of deleting a wrong array index; the derived canvas zIndex now stands a fresh walk over a transaction in flight (never the transaction-primed cache), so reads inside an open doc.transact and reads after its commit see the reordered z-order.
- f99cfc6: Release both sync subscriptions if the provider throws during attach bootstrap.
- 64c0afe: Preserve a peer's concurrent text insertion when undoing a block removal after receiving the insertion.
- 4147b7b: Reject attribute edits and type changes that would leave a page frame without its reference or give a frame attributes forbidden by its parent.
- 28148c5: Validate frame attributes on insertion: a page frame requires `frameId` and cannot have a title; a canvas frame can have a title but not `frameId`.

## 0.16.0

### Minor Changes

- a419a09: The database block carries the frozen columns (`frozenColumns` — the sticky
  left group's pin order). The column manager splits into the frozen / unfrozen
  lists with the pin / unpin action; the header drag and the manager's reorder
  stay within a group; the frozen cells stand sticky with an opaque background
  and the separator shadow over the horizontal overflow.
- a419a09: The database block carries the row-height preset (`rowHeight` — the normal /
  medium / large stands over one / two / four lines). The grid's toolbar gains
  the preset picker; the medium / large presets wrap the text cells with a
  line clamp and derive the track height from the font's line-box metric.

## 0.15.1

### Patch Changes

- 5322cd3: The mention mark carries the optional user-set display title (`title`) —
  the writer-supported override that stands over the consumer's live
  resolution at render time. `setMark` accepts the title over the mention's
  input (the absence is the default's stand — a title's reset stands the
  id-only mark); the run's text (the logical text's source) stands untouched
  over a title's set / reset.

## 0.15.0

### Minor Changes

- 42f3584: The orthogonal connector's fixed-sectors model: the connector block gains
  the optional `sectors` attr (the `{ axis, offset, from, to }` fixed runs —
  the exported `ConnectorSector` type over the strict validator's tuple
  check; the reader's lenient posture over the unknown attr stands). The
  parallel segment drag now commits the dragged run as a fixed sector (its
  carrier line — the axis + the offset) and keeps the rest automatic (the
  auto links re-route around the obstacles; the fixed run stands absolute
  over them); a sector whose extent collapses to zero leaves the data (the
  route stands stitched, the gesture's release and the commit stand the
  prune). The old `points` custom lines keep their stored-bends behavior
  until the next drag commit converts them to sectors (the `points` attr
  then drops). The automatic orthogonal route's selection stands the strict
  total order (the length, then the bend count, then the canonical geometric
  key — one deterministic winner over the equal set).

## 0.14.0

### Minor Changes

- d7807c7: The table's `columnWidths` read stands the widthless case: a table with no
  stored width entries (the import / the paste / the widthless insert's stand)
  reads no `columnWidths` attr (absent in the snapshot and in `toJSON`)
  instead of the default-filled positional array (absent key = the 100 px
  `DEFAULT_TABLE_COLUMN_WIDTH`). A stored entry keeps the full derived array
  (absent keys = the 100 px default). `insertBlock("table")` without
  `columnWidths` and `insertTableColumn` / `removeTableColumn` write no width
  entries — a widthless table stays widthless over column adds / removals.
  `setTableColumnWidth` with an equal value remains a zero-byte no-op.

## 0.13.0

### Minor Changes

- 49aaea5: Add `openDoc({ id })` for opening an existing document: the doc starts with a
  completely unwritten CRDT state, so `attach` sends no bootstrap and an
  unchanged document gains no version on the server. Until the first sync the
  reads are empty and `doc.meta.id` reports the opened id — a JS-side stand, not
  document data, which the incoming `meta.id` supersedes. The document belongs to
  the synced state: a local write before it arrives is rejected with
  `InvalidOperationError`. `createDoc` keeps seeding a new document, and its
  session still bootstraps with the full local state.

## 0.12.0

### Minor Changes

- 2bb955f: Add the database view's multi-key sort (`sort` block attr, the toolbar's sort control, the server-sorted reads over the bridge's `SortInput`) and the consumer-declarable system columns (the `Column.system` role `id` / `created` / `updated` over the row wire's instants: read-only, copyable, monospace id, localized instants, pinned last).

## 0.11.0

### Minor Changes

- de617e2: feat(database): add optional resizable document-block heights and consumer-owned total row counts; polish the grid toolbar, outer frame, empty states, and localized column creation in both document and standalone surfaces.

## 0.10.0

### Minor Changes

- b113562: The external-form database grid's header row is resizable: dragging the strip
  over its lower edge sets the height of every header cell at once, with the
  live preview and one commit on the release. The height lands in the block's
  `headerHeight` attr (document data — undoable, synced, restored on reload) or,
  over the `EditorProvider.databaseTableSection` contract, in the consumer's
  per-table value (one height over every block referencing the table; the
  block's own attr wins). The auto height is the drag's floor and read-only
  modes render no handle. The standalone `DatabaseTable` takes the same
  `tableSection` contract.

## 0.9.0

### Minor Changes

- db5cfee: The table's cells merge and split. A `table-cell` carries the optional
  `colspan`/`rowspan` attrs (default 1) and stands the anchor of a merged
  region: the cells the region covers are absent from their rows, so a row is
  legitimately shorter than the table's column set. `mergeTableCells` folds
  the rectangle between two grid corners into its top-left cell (its content
  stands, the covered cells and their content drop) and `splitTableCells`
  restores empty single cells over the region while the anchor keeps its
  content; both are one transaction (one undo step, one wire update).
  
  `resolveTableGrid(doc, tableId)` (and the pure `buildTableGrid`) resolve the
  grid — the anchors, their spans and the coordinate lookups — from the cells'
  column bindings; the strict validator checks the spans' bounds and overlaps
  instead of counting cells, and the read path re-derives a stale span
  (`normalizeMerges`) before validation, the same way the canvas z-order mirror
  is re-derived.
  
  `isMergeableRect(grid, rect)` stands the single mergeability predicate: the
  command validates a rectangle with it and the editor's menu reads the same
  stand, so an offered merge is an applied merge.
  
  The structural commands honour the regions: a column / row move or insert
  that would cut a region is rejected (`InvalidOperationError`), a removal
  inside a span shrinks it, and a removal a region's own cell stands on is
  rejected — the region locks its grid lines until it is split.

## 0.8.2

### Patch Changes

- d58429f: The table's `columnOrder` is now deduplicated (first occurrence) on the read
  path, in parity with the database's `rowOrder`. Two concurrent
  `moveTableColumn` calls of the same column used to converge to a duplicate
  column id in the raw order, which made the converged document fail
  `validateDoc` in both postures and throw `InvalidSnapshotError` on
  re-import; the raw residue stays reachable through `doc.raw`.

## 0.8.1

### Patch Changes

- 2cd7f10: The generic attr commands (`updateBlock` / `removeBlockAttr`) now keep the
  strict validator's doc-level invariants over the touched block: a
  `table-cell`'s `columnId` write / removal must stand the column at the cell's
  position in the table's `columnOrder` (a full row's stand), and a `database`'s
  `columns` / `tableId` removal must keep the strict invariants against the
  existing rows — the typed rejection instead of a state the strict validator
  rejects.
- 772a8a0: The generic attr's path (`setDatabaseTable`) now builds its post-patch
  check over the null-prototype's map (a hostile attrs key — `__proto__` —
  stands the inert own entry, not the prototype's write). The WHATWG href
  normalization (the mid-string U+0009/U+000A/U+000D strip + the C0 / space
  trim) stands the shared `normalizeHrefInput` export (the link-href's
  classifier's stand), so the consumer's download-href gate can stand the
  same normalization stand. The table layout's common primitives stand
  split over the sibling modules (the layout's accessors, the value's
  checks / widths / colors, the subtree-copy's helpers).
- 1a77fa3: The `removeBlockAttr`'s doc-level invariants now cover the flat page model's
  indent jump rule: removing `indent` (the block's outdent to 0) is rejected
  with a typed `InvalidOperationError` when the following block would be
  stranded, the `updateBlock`'s outdent parity. A mid-transact removal (the
  segment outdent's composition) stands the same in-batch escape.
- a7610aa: The `SyncProvider.sendUpdate` contract now documents its no-throw's
  posture: the callback runs synchronously inside the originating
  transaction, so a provider's throw stands the transaction's failure —
  the committed batch rolls back and the `transact`'s reject reaches the
  caller (the behavior is pinned by a test). Providers stand the buffering
  stand instead of throwing (the WsSyncProvider's pending buffer over the
  closed socket).
- ebe7313: The `setAttribute` no-op stand now holds over the object-form values (the id-only mention reference, the typed attribute value): the stored value is compared over its plain snapshot (the read path) structurally, so a set of the same value stands no write, no undo step, and no wire update.
- f1f3679: The strict validator's dangling-child check now runs over the `blocks` record's own keys (`Object.hasOwn`) instead of the `in` operator: a dangling child id that collides with an `Object.prototype` key (`toString`, `constructor`, …) is reported instead of standing as a present block. The empty reply's payload behavior (the frame-type byte only) is documented.

## 0.8.0

### Minor Changes

- 348f4ad: A protocol-relative href (`//example.com/page` — the slash / backslash
  pair's equivalence) stands the `web` class: the browser resolves it against
  the document's scheme, so it is an absolute URL, never a relative path. The
  validator's gate is unchanged — the form was accepted before and stays
  accepted.

## 0.7.0

### Minor Changes

- ad563a8: The `link` mark's href takes the `mailto:` email and the `tel:` phone forms
  alongside the http/https URLs and relative paths (the validator's and the
  writer's single gate). `linkHrefKindOf` classifies the normalized href as
  `web` / `mailto` / `tel` / `relative`, or `null` for any other scheme.

## 0.6.0

### Minor Changes

- b8e3dc9: The canvas's frame stands a first-class z-order element: the `frame` type
  joins the surface's canvas elements' z-order (the explicit `zIndex` over
  the frame's registry spec, the `setZOrder`'s reorder over the frames, the
  dense mirror's normalization / the strict validation's parity), and the
  frame's render's view-back's pin stands off — the paint order is the
  surface's children's order over every canvas type (the frame stands its
  data's slot; the legacy documents' frames stand their existing slots — no
  migration). The selection's toolbar stands unified over the canvas's types:
  the single `group` (the container) / the single `frame` selection renders
  the standard arrange's toolbar (the z-order's menu — the bring-forward /
  to-front / send-backward / to-back's picks, one `setZOrder` each, the edge
  states disabled) — the same mechanism over the shapes (the container and
  the frame carry no style attrs of their own, so the menu is the toolbar's
  whole content). The strict validator's all-or-nothing invariant now spans
  the frame (the load's path is unchanged — the snapshot's normalization
  runs before the validation; a pre-upgrade snapshot validated directly
  stands the frame's index's gap over the strict's read).

## 0.5.0

### Minor Changes

- acb03c6: The mermaid diagram preview's viewport (the `./mermaid` subpath): the diagram now renders over a pan/zoom viewport — the `ctrl`/`cmd` + wheel's zoom at the cursor (0.25–4x), the plain wheel's vertical pan, the drag's pan, and the hover toolbar (zoom in / out, the percent label, the fit-to-view button, the reset) over the diagram. The fit stands the diagram into the visible viewport (capped at 100% — the small diagram stands its natural size, centered); the reset restores the default view. The view persists over the code block's new optional `zoom` / `panX` / `panY` attrs (the null idiom — the reload restores the view, the panes share it over the wire; the persisted coordinate stands the clamped stand — the sub-wrapper content's centering offset is the identity's canonical coordinate, so the peer's adopt stands the no-write parity). The bottom-edge's resize (the editing mode's stand) stretches / clips the diagram's height over the new optional `height` attr (absent = the diagram's natural's height — the auto's stand; the drag's linear stand over the pointer delta, the keyboard's step per press). The attrs are additive over the `code` block's schema; the code mode stands the attrs inert.

### Patch Changes

- 75e6caa: Fixed the canvas surface's bulk stand (the large canvas's quadratic
  guards): the per-command z-order mirror's refresh now skips the
  unchanged siblings (the yjs's equal-value `set` allocates a new item —
  the bulk insert of a 5000-figure surface stood the 4 GB allocation and
  the crash), and the dense z-order's read derives the surface's positions
  once per transaction (the per-block walk over the surface's whole
  children stood the bulk read's quadratic stand — the 5000-figure
  `toJSON` dropped from ~14 s to tens of ms). The derived read's
  convergence's stand stands (the walk over the current's order, the
  stale's mirror's tolerance, the mid-transaction's parity).
- Add the `removeBlockAttr(id, key)` command (exposed on `Doc`): removes one
  optional attr from a block's attrs map in a single transaction — one undo
  step, one wire update. The absent key stands the no-op (no write); the
  unknown block throws `UnknownBlockError`, the block type without attrs
  throws `InvalidAttrsError`, and the post-removal validation rejects a
  required attr's removal and the canvas block's invariant's violation
  (same gates as the `updateBlock`'s write path). The registry's `undefined`
  filter is untouched — the removal is the explicit path, and
  `updateBlock`'s set/overwrite semantics stand.

## 0.4.0

### Minor Changes

- 6b1f954: Document-level attributes: the additive `DocMeta.attributes` field
  with the `setAttribute` / `removeAttribute` commands and the
  `InvalidAttributeError` over reserved keys and unsupported values.
  The value union: `string | number | boolean | string[] | MentionRef |
  TypedAttributeValue` — the typed form (`{ type, value }` over the
  `ATTRIBUTE_TYPES` enum: string / number / boolean / list / mention)
  stores the declared value type as data (the consumer's type-picker's
  parse contract). The `MentionRef` is the id-only reference
  (`{ id }`, the legacy `{ id, label }` snapshot still readable and
  validated) — the display label is the consumer's resolution, never a
  document field. The record is CRDT-represented (the `meta.attributes`
  nested map), converges over the wire (the whole-record LWW over the
  concurrent init), and the change flows into the `metaChanged` signal
  with the meta's revision bump.
  
  The `DocMeta.attributesOrder` field (the attributes' display order) with
  the `reorderAttributes(order)` command: an optional permutation of the
  `attributes` keys, CRDT-represented as a `meta` array, normalized in
  `fromJSON` / the validator (unknown keys dropped, missing keys appended,
  absent over the empty record). `setAttribute` / `removeAttribute` maintain
  the field (a new key appends, a removed key drops, the empty order is not
  emitted). `reorderAttributes` takes a full permutation in one transaction
  (`InvalidAttributeError` over a non-permutation, a no-op stand over the
  same order). Absence is the legacy stand (the sorted record order) —
  older data reads unchanged.
  
  The `renameAttribute(fromKey, toKey)` command (the key's rename): one
  transaction (one undo step, one wire update) that moves the attribute
  under the new key — the value's form (the plain / the typed wrapper) moves
  as-is, and the display order keeps the key's position (the entry's
  replacement). An absent source key and a same-key rename are no-ops; the
  target key runs the full key validation (the reserved's / the prototype's
  rejection), and a rename onto an existing key throws the typed
  `InvalidAttributeError` (the record is key-addressed — the rename would
  clobber the target's value).
- f5d29df: The `mention` mark stands the target's identity only: the `setMark`
  input no longer accepts a `label` (the writer stands the id-only
  `{ kind, id }` mark), and the mark's `label` field is now the legacy
  snapshot — tolerated over the lenient read and accepted by the strict
  validator when present (non-empty), ignored otherwise. The display
  label is the consumer's resolution (the run's text stands the
  insertion-time label). Pre-id-only documents (the `label` snapshot in
  the data) stay readable and validatable.

## 0.3.0

### Minor Changes

- 8f6a3d6: - Add first-class file blocks with consumer-owned file ids, live rename subscriptions, reader downloads, and PDF previews.
  - Replace URL-based blob resolution with Blob+metadata stores and remove the legacy `blobResolver` prop.

## 0.2.2

### Patch Changes

- 745f1d7: The redo of a remounting step (a type change) restores the pre-change
  selection seat: the redo's stack item carries the pre-undo snapshot,
  which over a remount is the lost-caret residue (none/blocks) rather
  than the pre-change seat. The redo falls back to the seat the matching
  undo restored when the item's own snapshot is not a text selection and
  the undo itself restored a text seat (the remount's case); a non-text
  undo restoration (the canvas' blocks selection) is a legitimate
  pre-undo selection and the redo restores its own snapshot. The view's
  history reseat window suppresses the remount's transient selection loss
  over the undo/redo, and the reseat re-runs when the restoration's
  emission lands.

## 0.2.1

### Patch Changes

- c0559db: The mark commands stand the Y.Text format's length contract: `setMark`
  (the exclusive path) and `unsetMark` passed the range's end offset as
  the format's length argument (the Yjs `format(start, length)` signature).
  Over a range whose `from + to` exceeds the text's length the command
  extended the block's text with line breaks (the overhang's characters
  got the mark or the drop) — the ghost empty lines over the mark's
  toggle. The mark now stands the exact `[from, to)` bounds (the length is
  `to - from`); the text is byte-stable over the toggle.

## 0.2.0

### Minor Changes

- 0791efb: The `embed` block gains the persisted view attrs: the optional `zoom`
  (the scale factor, positive) and `panX` / `panY` (the pan offsets, px).
  Absent or `null` stand the identity view (the attrs' null idiom — the
  values are never removed, `null` = the view cleared). The reader stands
  the unknown attrs over the older data (absent = the identity); the
  validator stands the finite-number / positive-zoom rules over the
  strict's path.
- 48ef4fb: The `embed` block's height stands the stretchable stand: the
  `--docblocks-embed-height` token (300 px) is the default — the minimum,
  and the block's bottom edge stands the resize handle (the hover reveal's
  grip bar, the `cursor-row-resize`'s stand, the keyboard's arrows over
  the 16 px's step — the slider's aria). The drag stretches the wrapper's
  height over the gesture (the live's stand), and the rest's commit stands
  the block's new `height` attr (px; absent or `null` = the token's
  default — the null idiom's stand, so the reload restores the stretched
  stand and the panes share it over the wire). The stretch only stands
  over the minimum (the drag over it clamps, the clear stands the `null`'s
  write); the read-only's stand gates the handle off.

## 0.1.3

### Patch Changes

- 5971d30: `PresenceState` now passes through the awareness payload's sharing
  contract fields — the consumer user identity (`userId` / `name`), the
  opaque ciphertext selection entries (`selections`), and the publication
  counter (`seq`). The ws-provider mapper validates them defensively; a
  legacy frame keeps its pre-sharing shape.

## 0.1.2

### Patch Changes

- bf92634: The README's snapshot shape stands the actual JSON form: the document
  fields (`id`, `title`, the optional `avatar`, `createdAt`) stand at the
  top level of the snapshot next to the `blocks` map — the former `meta` /
  `children` top-level description was wrong (the `children` order lives
  inside the blocks, the `meta` object does not exist in the JSON).
- b66e45e: The cross-minor as-is stand reaches the KNOWN block types: an additive
  top-level field (a future minor's data) on a known type no longer stands
  dropped on `fromJSON` — the layout writer keeps it with the generic
  storage semantics (the opaque writer's parity) and the snapshot reader
  passes it through (sorted keys, the `Y.Text` field reads as runs), so a
  load → save cycle never loses unknown data.
  
  The mark value's as-is stand completes too: an unknown mark with a
  non-boolean primitive value (string / number) is preserved on read —
  the reader previously kept only the `true` and the object value shapes,
  silently dropping the primitive ones on save.
- c5a38d2: The link href's gate mirrors the WHATWG URL parser's full input
  normalization: ASCII tab / LF / CR (U+0009–U+000D) are removed from ANY
  position (plus the edge C0 / space trim) before the scheme detection. A
  mid-string control could not hide the scheme before — `java\tscript:…`
  carried no scheme per the `^[a-z][a-z0-9+.-]*:` test, while the browser's
  URL parser strips the control and resolves the `javascript:` scheme, so a
  documented link executed as script. The gate is the single stand of the
  validator's link check, the renderer's href gate, and the paste's
  markdown link re-gate.
- 769c12a: The reactivity's handler isolation: a subscription handler's throw (the
  handlers fire inside the Yjs transaction, the afterTransaction hook) no
  longer rolls back the caller's committed batch (the `transact`'s rollback
  guard would catch the listener's throw otherwise) and no longer aborts the
  remaining handlers of the emission — the throw stands the logged error,
  the emission continues, and the batch stays committed and undoable.
  
  The export's stable key order: `toJSON` assembles the blocks in sorted id
  order — the Y.Map's iteration order depends on the creation history, so
  converged peers stood the same data in different key orders before. The
  converged peers' exports are byte-identical now (the `JSON.stringify`'s
  bytes stand the convergence's check, not just the deep equality); the JSON's
  object order is semantically irrelevant — the children's arrays carry the
  document order.
- 72fdfd3: The block and mark registry lookups stand the own-property stand over the
  prototype-key values (`constructor`, `toString`, ...): the unknown block
  type named by a prototype key keeps its data over the `fromJSON` /
  `toJSON` round-trip (the opaque stand — the reader's lenient contract),
  the strict commands refuse the unknown type and mark, and the export's
  attr assembly writes own properties only (no prototype swap over a
  hostile attr key).
  
  The same stand over the remaining lookup points: the `changeBlockType`'s
  attrs merge (the target spec's whitelist membership over the own
  properties — the hostile key stands reset like the type-specific attrs,
  the patch's hostile key stands the strict rejection, the own writes keep
  the prototype's setters out), the strict mark-field validation (an
  unknown field named like an `Object.prototype` member stands the
  rejection — the strict posture rejects rather than preserves it), and the
  export's
  id-keyed assemblies (the own writes over the `blocks` / `rows`
  dictionaries — the wire's defense in depth).

## 0.1.1

### Patch Changes

- The README's `createDoc`'s contract stands the actual initial state (only
  the root block — no auto first paragraph).

## 0.1.0

### Added

- The initial release of the headless CRDT document engine
  (dependencies: `yjs`, `y-protocols`; no UI dependencies — the server,
  the blob resolution, and the persistence are consumer-side concerns).
- The document data format (JSON `v: 1`): the document meta (`id`,
  `title`, the optional `avatar`, `createdAt`) + the flat block map
  (`id → block`) with the explicit order via `children: [blockId]`; the
  JSON ↔ Yjs layout is isomorphic (every JSON field has exactly one Yjs
  image — the root's `children` live in the registered `rootOrder` array,
  and each non-root block carries a Yjs-layout-only `parent` field that
  never reaches the JSON).
- The block and mark registry as the single source of truth, with the
  generated discriminated-union types (an invalid attribute is a type
  error at the call site) and the typed command errors (the
  `UnknownBlockError`, the `InvalidRangeError`, the `DetachedBlockError`, ...).
- The v1 block types: `root`, `paragraph`, `quote`, `heading` (levels
  1–6), `list-item` (`bullet` / `number` / `task`, the nesting over the
  `indent` attribute), `callout` (the `variant` + the additive
  `color?` / `icon?` overrides), `code`, `divider`, `image` (the opaque
  `src` key), `embed`, the `table` / `table-row` / `table-cell` triple
  (the cells are the mini-docs; the column set is the shared
  `columnOrder` id array + the cell's `columnId` binding), the
  `database` block (the inline `columns` + `rows` form and the external
  `tableId` form), and the five canvas types (`surface`, `shape`,
  `connector`, `frame`, `canvas-text`) with the optional `geometry`.
- The text model: a single `Y.Text` per text block with the
  character-attribute marks (`bold`, `italic`, `strike`, `underline`,
  `code`, `link`, `color`, `highlight`, `mention`) and the JSON run
  array (`content: [{ text, marks }]`); the formatting is a pure
  attribute op, so the character identity survives the concurrent
  formatting and deletion.
- The semantic command API (the only path for the normal editing): the
  block commands (`insertBlock` / `updateBlock` / `moveBlock` /
  `removeBlock` / `changeBlockType`), the text commands (`insertText` /
  `deleteText` / `setMark` / `unsetMark`), the document meta
  (`setTitle` / `setAvatar`), the geometry and the z-order
  (`setGeometry`, `setZOrder`), the database row commands, and the table
  row / column commands; `transact` batches the commands into one undo
  step and one wire update.
- The selection view (points and ranges, the rebase rules over the
  concurrent edits) and the per-document undo / redo history; the
  selection is the client / view state, never document data (the other
  clients' selections travel only in the ephemeral awareness).
- The CRDT-level power-user API: `encode` / `encodeUpdate` /
  `applyUpdate` / `toJSON` / `fromJSON`, and the explicit `doc.raw:
  Y.Doc` escape hatch (not guaranteed across versions).
- The transport layer: the `SyncProvider` interface + the
  `WsSyncProvider` (the standard y-protocols over WebSocket,
  wire-compatible with `y-websocket` / `pycrdt`) and the `attach(doc,
  provider)` glue (the origin guard + the full-state bootstrap; the
  send buffers over the not-open socket); the presence over the
  y-protocols awareness (the selection + the `updatedAt` per peer, the
  ~30 s staleness TTL).
- The frame as the viewport window into its own surface (no children,
  no content, no `zIndex`) + the page frame block (the `frameId?` weak
  reference); the canvas z-order stands the derived dense 1..N mirror
  (`derivedZIndex`, re-derived on load).
- The complementary reader / validator postures: the strict validator
  (only the known types and marks) and the lenient reader (the unknown
  type → the placeholder fallback, the unknown mark → ignored, the
  unknown attribute → ignored) — the forward-compatibility across the
  minor versions of the major data format.
