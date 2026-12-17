# Optional database bridge extensions

DBX/1 extends `DatabaseBridge` protocol 2. The package ships declarations, a capability descriptor, test vectors, an optional import wizard and the reference formula evaluator (the `docblocks-react-ui/formula` subpath). The playground’s in-memory bridge implements `formulas` for testing the editor. Do not return computed columns to the classic grid. A server withholds computed schemas, rows and events from classic clients (including already open subscriptions); an incompatible read or subscription fails with `protocol_mismatch` before delivery. Even with a compatible client, the server must reject every ordinary write to a computed column.

## Negotiation

`DBX_REVISION`, `DBX_DESCRIPTOR`, `getDatabaseExtension`, `DatabaseBridgeExtensions`, the six section interfaces and their input/result types are named exports from `docblocks-react-ui`. No database deep imports are needed. `validateProtocolDescriptor` still requires the v2 baseline. Use its result for `getDatabaseExtension(bridge.extensions, capabilities, section)`: this returns the original section only if its capability and all its methods are present. It does **not** check permissions. No extension is required for baseline functionality.

| Section (type)                         | Capability           | Methods                                                                                                       | Intended controls and fallback                                                                                                                     |
| -------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `imports` (`ImportJobsExtension`)      | `importJobsV1`       | `stageImport`, `previewImport`, `startImport`, `getImport`, `listImports`, `cancelImport`, `readImportIssues` | Catalog import needs a create grant, not an existing table ID. Otherwise keep the picker; do not construct a table with partial row/column writes. |
| `conversions` (`ConversionsExtension`) | `columnConversionV1` | `getConversionOptions`, `previewConversion`, `applyConversion`                                                | Apply requires data edit and history. Otherwise omit conversion; never substitute `updateColumn`.                                                  |
| `formulas` (`FormulasExtension`)       | `formulaV1`          | `getFormulaRegistry`, `previewFormula`, `saveFormula`                                                         | Save requires data edit and history. No client evaluator or writable scalar fallback.                                                              |
| `views` (`ViewsExtension`)             | `namedViewsV1`       | `listViews`, `createView`, `saveView`, `deleteView`, `setLastView`, `subscribePersonal`                       | Table read permits own views; shared save requires a separate grant. Otherwise retain the baseline grid and its settings.                          |
| `board` (`BoardExtension`)             | `kanbanV1`           | `snapshotBoard`, `readLane`, `moveCard`                                                                       | Board reads require views and table read; moving also requires data edit and history. Otherwise keep the grid or omit move controls.               |
| `history` (`HistoryExtension`)         | `reversibleEditsV1`  | `getInverse`, `reverse`                                                                                       | Without private inverse support do not offer reversible writes. Existing baseline history is unchanged.                                            |

### Selecting the scalar profile

By default, pass the original bridge to `DatabaseTable` or `EditorProvider`. Both grids offer `exact-v1` when `openProjection` is present. Each mounted table keeps its own handle across filter and sort changes. The grid waits for a matching descriptor and subscription `ready` before showing rows or enabling writes. It checks every registration, including reconnects, and suspends dependent reference catalogs until their own registrations are confirmed. A failed offer or mismatched echo does not trigger a classic read. The separate `useDatabaseTable` hook for custom renderers remains a classic protocol 2 client.

If the host already opened a handle, pass that handle **and the original offer**. The grids use the handle directly without negotiating a second time. Each embedded block still has an independent snapshot, subscription and undo history. Nested providers inherit the offer only for the same bridge. The editor’s table picker uses the same profile to list and create tables; use the original bridge for the import wizard and `useTableList`.

```tsx
const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const handle = await bridge.openProjection!(offer);

const standalone = <DatabaseTable tableId={tableId} bridge={handle} projection={offer} />;
const embedded = (
  <EditorProvider doc={doc} databaseBridge={handle} databaseProjection={offer}>
    <Editor />
  </EditorProvider>
);
```

A handle without `openProjection` and without an explicit offer is treated as classic. An unexpected projection fails validation. Never use the response descriptor as the expected offer.

Exact integer and numeric edits, clipboard values and filter operands retain canonical strings. Display precision rounds only the rendered value, with ties away from zero. A saved classic numeric predicate is encoded from the number already present in the view, using the column schema. This does not rewrite the saved view or recover precision already lost in classic mode. When the adapter rejects a saved filter, editors can explicitly clear the filter and reload. The grid never clears an incompatible operand automatically.

Call the optional `openProjection({ revision: "DBX/1", scalarProfile: "exact-v1" })` on the original bridge **before** using extensions. It returns a separate `ProjectedDatabaseBridge`, not a new socket or a change to an existing mount. The adapter agrees on the profile with its server. Check `validateProtocolDescriptor(descriptor, offer)` on the returned bridge's `describeProtocol()` and on every subscription `ready`, including reconnect. The descriptors must echo the offer. Absence, an unsupported offer or a mismatch never silently selects another codec. An original bridge without `openProjection` supports only classic protocol 2. `validateProtocolDescriptor(descriptor)` expects the classic, unprojected descriptor.

In `exact-v1`, ordinary and computed integer/numeric cells and typed operands use canonical base-10 JSON **strings** on writes, in formula literals and previews, filter operands, page and lane reads, receipts, status and live/replayed deltas. Integer is signed 64-bit. Decimal allows at most 1,000 digits, including the integer zero before a fraction, and 128 fractional places. No exponent, leading plus, leading integer zeros, negative zero, trailing fractional zeros or whitespace. Compare and calculate without binary floating point. Division rounds half away from zero to at most 18 fractional places. Wire `null` is not a numeric zero. JSON within a JSON column, raw source files, structural numbers (counts, sequence and order keys) and classic v2 values do not change. Cursors and decoded event buffers cannot cross profiles. Row display results remain strings or null. Use the advertised filter operators (`is`, `>=`, `empty`); formula function IDs are not filter operator aliases. Only an errored computed cell matches `formula_error`.

`ProjectedColumnCreateInput` and `ProjectedColumnUpdatePatch` exclude formula-bearing variables. Classic signatures remain source-compatible. Types do not filter arbitrary runtime keys; serialize only owned write fields and enforce computed-cell rejection on the server. Formula registry limits count root depth (32), node occurrences (256) and UTF-8 bytes per decoded string literal (4,096).

### Host boundary

`DatabaseTableGrants` describes table access separately from protocol support, document editing and permission to create a table. The server remains authoritative at each call and on event delivery. Render `DatabaseImportWizard` with `bridge`, the independent create grant `canImport`, and `onSelect(table: TableRef)`. It shows an import action only after the projected descriptor confirms import support. Supply a session-scoped bridge (or remount on identity change). Closing the wizard stops polling, not the job. Reopen it to inspect active or recent jobs. Only an explicit selection of a succeeded job calls `onSelect`; the catalog host can then navigate to the table. To offer import in the editor’s `/database` picker, pass `databaseCanImport` on `EditorProvider` (default: false). A block host must also recheck the document grant and the original mounted block before linking. No router, parser, transport or job store belongs to the package.

`Column.formula` and `RowWire.cellErrors` are optional read metadata. `Reversible` contains only `{ reversible: true }`. Fetch credentials with `history.getInverse` in the originating session, even when recovering a receipt from `getOperationStatus`; never put credentials in the shared receipt, status or feed. Private view invalidations have no public payload or sequence number.

Preview column nullability is the effective published constraint. An invalid required cell discards the row; only skipped cells in retained rows count toward `skippedCells`. A parser enforces both its uploaded and expanded byte budgets while reading, independently of ordinary request size. On a private watch, read the initial view list only after registration acknowledgement and reread after reconnect acknowledgement. The origin does not receive its own private invalidation. The body revision governs view save/delete; disagreeing context is `validation/revision_mismatch`, a stale revision is `conflict`.

An inaccessible private ID or hidden table is indistinguishable from missing (`not_found`, no reason). Denied writes to visible resources use `forbidden/permission_denied`. Translate only allowlisted safe error fields into the public error. `originSessionId` is a client-instance correlation ID, not authority to fetch inverse data. Unrepresentable events, missing origins and missing receipts become `invalidate` frames with the original transaction chain. An expired receipt becomes null, even on duplicate delivery; deduplicate by sequence, not by comparing payloads. Complete public frames and separate private responses are included in the live/recovery vectors.

## Named views

Both grids enable the view selector after `exact-v1` and `namedViewsV1` are confirmed, all six `views` methods are present and the host supplies `read: true`. Use a bridge scoped to the current account and replace it on identity change. In the standalone table, `managePersonalViews` allows saving, renaming and deleting a personal copy without `editData`. Document view mode, published documents and an explicit standalone `readOnly` hide view controls even with that grant. Saving the common view requires `saveCommonView`. Enforce these grants in the adapter too.

The standalone table opens the last accessible choice and calls `setLastView` on selection. Filter, sort, row height, column width, order, visibility and freezing changes edit the current draft. Store the optional `grid.rowHeight` preset (`normal`, `medium` or `large`) with each view. Omission selects `normal`. Both layouts are retained, including board preferences when rendering the grid. Block dimensions remain separate. Use **Save** for the selected view and **Save as** for a new personal copy. On conflict, reload or save a copy; a missing or inaccessible personal view falls back to the common view and clears its draft.

Linked blocks offer exactly two choices. **Common** follows the table’s shared configuration, which cannot be edited from a block. **Block view** uses the document’s own filters, sort keys, column layout and board settings. Document editors switch with `viewSource` (`common` by default, or `block`). Switching back to common preserves the block settings. Other readers of the document see the same choice. Block edits never save a named view, create a personal copy or change the standalone selection. Table data edits remain subject to `editData` in both views. Use a matching `docblocks-core` build with `viewSource` support.

The adapter migrates existing user settings once per owner and table, on first supported read, to a personal view only if preferences exist. In the standalone table, named views replace the legacy `view` / `onViewChange` storage for these settings. The grid never imports a shared block’s attributes into a private account. Without the extension or an explicit read grant, the baseline storage path is unchanged for accessible tables.

Resolve `subscribePersonal` only after registration is acknowledged. The grid reads `listViews` after acknowledgement, after private invalidation and after a confirmed reconnect. A remote revision does not replace a dirty draft. The adapter sends no private echo to the initiating session; grids mounted with the same original bridge notify siblings to reread the list without sharing drafts. Common saves publish one public invalidation. Do not send personal view identifiers, names or configurations through the public feed, operation status or document sync.

## Kanban boards

With `namedViewsV1`, `kanbanV1` and the complete `board` extension, either grid can switch a view to **Board**. Choose a single-select enum field. A nullable field adds an unassigned lane. Board settings select the card title, fields on the card and in the row dialog, and the order and visibility of lanes. `board.fieldIds` lists additional fields on the card. `board.detailFieldIds` lists the visible dialog fields in order, including the title if selected. An empty list puts all fields under **Hidden fields**. Older views without this property initially show the card title and fields in the dialog. Drag a lane by its handle, or focus the handle and press ↑ or ↓. These changes do not edit the enum catalog. If the grouping field disappears, select another one or return to **Grid**. Apply board settings to update the standalone draft or commit the block attributes, or close the dialog to discard changes.

Open a card or hover over a grid row and choose **Row details** beside its menu. The dialog shows the configured detail fields on the board, or the visible columns in grid order. Expand **Hidden fields** for the rest. Data editors can click a value to edit it against the row revision. Row details use the grid’s field controls, including a calendar with time segments for timestamps and searchable lists for references. Pickers open inside the dialog. A date or single reference selection saves immediately. Other drafts save when focus leaves the field, on Enter, when closing the dialog or after three seconds of inactivity. Use Shift+Enter for a line break. Failed saves keep the draft open. Computed and system fields stay read-only. Adding a card opens its editor.

`snapshotBoard` returns all options and their filtered counts at one table head. The client reads visible lanes in pages of up to ten rows. Each lane has its own cursor. Bind cursors to the table, query, lane and snapshot; reject expired cursors rather than mixing revisions. Existing table and reference subscriptions refresh the board without a separate board feed. The query includes unsaved filters and sort keys and must stay out of public events and receipts.

Data editors can create a card in a lane. Moving also requires reversible history. Drag anywhere on the card except linked-row chips and the **Move to…** button. That button appears on hover or keyboard focus and stays visible on touchscreens. Without sorting, place the card relative to a loaded row: after card ten means before card eleven even when the latter has not loaded. An empty destination preserves physical order. With sorting, only cross-lane moves are available, and only the enum value changes. Validate the row revision, query fingerprint, head and placement atomically. Reject stale moves without changing data and return a private inverse through the history extension. Undo and Redo use the same history as the grid.

## Live delivery and recovery

Each mounted grid registers its own logical subscription after its snapshot. The adapter multiplexes those listeners over one physical feed per transport, projection and table. Keep authorization scopes separate. A late listener needs its own `ready` and ordered replay from its own `afterSeq`; reusing the first listener’s cursor can lose updates. Remove a logical listener on unsubscribe and close the feed when its last listener leaves. Never open a socket per lane. The in-memory playground demonstrates this arrangement for named views.

Match `prevSeq` to the last applied sequence, not to an assumed increment of one. A duplicate does not reapply a write. Gaps trigger a fresh snapshot. During reconnect, suspend delivery until the projection is confirmed again. Recheck the private selection before restoring the draft; an inaccessible selection falls back to the common view. An adapter must settle or reject pending private registrations on disconnect or access loss, including registrations that have not yet returned a handle. The client releases a late handle if its registration is obsolete. A `permission_lost` reset clears the affected table and stops automatic recovery. Published articles still receive only their document snapshot, while independently authorized tables can update live.

Switching layouts retains the loaded board pages within the same table session. A refresh keeps the previous snapshot visible until its replacement is available and restores visible lane depth and scroll position by row ID, with a neighboring loaded card as fallback. Large grids render only a window of rows plus active edits. The grid preserves a single selected cell by row and column ID rather than retargeting its previous index. Card details open with Enter and close with Escape. Touch users can scroll on a card and use its move menu instead of dragging.

## Reversible edits

Pass `grants={grants}` to `DatabaseTable` or `databaseTableGrants={tableId => grantsById.get(tableId)}` to `EditorProvider`. A configured resolver returning no grant, or a grant with `read: false`, withholds that grid. `editData: false` disables data edits even in an editable document. Omitting grants preserves baseline editing but does not authorize reversible operations. The bridge must still check access on every request.

A confirmed local save adds one step to the initiating grid’s Undo stack, alongside ordinary table edits. A missed reply triggers status checks for the original operation ID. **Check status** continues a pending check without sending another mutation. Undo and Redo each call `reverse` with a fresh operation ID and fetch the next private key separately. Unrelated delivery never records history. Expired steps are reported and discarded; a conflict leaves the step available. Relinking, revoking edit access, terminal stream failure and unmounting discard private history. A matching reconnect can resume a pending check.

The bridge owns atomic restoration of data and saved view predicates. In the initiating grid, a type change also removes obsolete local predicates. Undo restores those predicates without replacing unrelated edits; ambiguous or conflicting groups are not overwritten. Use a matching `docblocks-core` build with linked-table filter maintenance for embedded grids: automatic filter repairs synchronize without a separate document Undo step.

## Column conversions

In either grid, **Change type** in the column menu requires `exact-v1`, an explicit data edit grant, `columnConversionV1`, `reversibleEditsV1` and both complete extensions. System, computed, JSON and row-reference columns are not eligible. The dialog offers only supported targets from `getConversionOptions`. Date ↔ timestamp requires an explicit time zone.

`previewConversion` checks the whole column, not just the current page or filter. The dialog shows samples, the total number of invalid rows and visible dependencies. Selecting a sample or issue finds its row in the current query, loading further pages if necessary. A filtered-out or unavailable row is reported without changing the filter. Invalid values or incompatible formulas prevent Apply.

`applyConversion` sends the preview ID, not converted cells. The bridge must validate both the preview’s column revision and table head before committing atomically. A rejection requires a new preview. Preserve exact values in private history, including original text such as `"001"` and restorable deleted rows. The bridge removes only the target column’s predicates across saved views, preserves sorting, and restores affected state on Undo. It must not expose other users’ private dependencies. The initiating grid handles its local filter separately.

## Formula editor

Choose **Formula** when adding a column, or edit an existing formula from its column menu. A table can contain multiple formula columns. Type part of a field name, column ID or function name to see suggestions at the caret. Navigate suggestions with ↑ or ↓, insert with Tab or Enter, and dismiss with Escape. Function completion places the caret inside the parentheses. The preview displays up to 10 sample rows. The editor loads the bridge's function registry when opened. It sends `previewFormula` the parsed expression and registry version, plus the column ID for replacements. Save requires a result type and no diagnostics for the current expression. Errors in individual sample rows do not prevent saving. A registry mismatch blocks editing the affected formula. If the schema changes, reopen the editor to review the new schema before saving.

For example, ``mul(`Unit price`, 2)`` references a column by name and multiplies it by an integer. The bridge receives an AST with column IDs, not this text. The editor doubles backticks within names and uses `@"column-id"` for ambiguous names. `2:numeric` distinguishes a whole decimal from an integer. `null:date` denotes a typed null. Ordinary single and double quotes preserve backslashes; `e"line one\nline two"` uses JSON escapes.

A replacement keeps the column ID and name. The editor warns before a change of result type. After a successful type change it removes obsolete conditions for that column from the current view, preserving sort keys and edits made against the new type. Conditions have no persistent IDs: the editor compares the group path, operator and value across observed view updates. The bridge is responsible for other saved views. Replacing an expression without changing its type leaves filters intact.

## Reference formula evaluator

`docblocks-react-ui/formula` exports `FORMULA_REGISTRY_1`, `validateFormula` and `evaluateFormula` for the playground and tests. The validator checks function signatures, field references, literal domains and expression limits. The evaluator computes one row using exact arithmetic and UTC timestamp normalization. The grid never substitutes these functions for the bridge’s preview or computed cell values.

## Local adapter check

From the repository root, build and pack the exact local candidates together. A directory for local outputs must already exist:

```sh
make build
npm pack -w docblocks-core -w docblocks-react-ui --pack-destination "$OUT"
node --test test/packaging/dbx*-vectors.test.mjs
npm run test:packaging
```

Install **both local tarballs** into an isolated consumer, not a released package with the same version number. Compile its adapter against `DatabaseBridge` imported from the package root. The packaging gate checks the installed declarations with strict Bundler and NodeNext resolution.

The manifest is available at `docblocks-react-ui/conformance/dbx-v1/manifest.json`, and each `X01.json` through `X09.json` is available under the same prefix. Record the manifest's `revision`, `fixtureRevision` and `sha256` together with the package commit. The digest covers the concatenated raw file bytes in manifest order. Each case supplies setup (`given`), calls or ordered scenario steps (`when`), and observable projections (`then`). Symbolic references bind generated IDs, cursors and receipts from earlier calls; expected projections are not complete wire responses. Literal tuples in the scalar formula cases expand to typed AST nodes. The fixtures cover legacy negotiation, imports, conversions, formulas (the registry-1's review vectors over the exact scalar arithmetic and the temporal's normalization), views, boards, live replay and recovery respectively.

The manifest check verifies integrity and structure, **not** adapter behavior. Behavioral conformance requires running the scenarios against the adapter, its authoritative DTOs and both UI surfaces. The decimal wire encoding, rounding and NULL cases are candidate expectations; they do not change baseline v2 wire semantics.
