# Optional database bridge extensions

DBX/1 is an **adapter contract candidate** on top of `DatabaseBridge` protocol 2. This package exposes declarations, a capability descriptor and test vectors. The editor, standalone grid and playground do not implement these features yet. Do not advertise them or return computed columns to this UI. A server withholds computed schemas, rows and events from classic clients (including already open subscriptions); an incompatible read or subscription fails with `protocol_mismatch` before delivery. Even with a compatible client, the server must reject every ordinary write to a computed column.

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

Call the optional `openProjection({ revision: "DBX/1", scalarProfile: "exact-v1" })` on the original bridge **before** using extensions. It returns a separate `ProjectedDatabaseBridge`, not a new socket or a change to an existing mount. The adapter agrees on the profile with its server. Check `validateProtocolDescriptor(descriptor, offer)` on the returned bridge's `describeProtocol()` and on every subscription `ready`, including reconnect. The descriptors must echo the offer. Absence, an unsupported offer or a mismatch never silently selects another codec. Without `openProjection`, use classic protocol 2 with no DBX operations. `validateProtocolDescriptor(descriptor)` expects the classic, unprojected descriptor.

In `exact-v1`, ordinary and computed integer/numeric cells and typed operands use canonical base-10 JSON **strings** on writes, in formula literals and previews, filter operands, page and lane reads, receipts, status and live/replayed deltas. Integer is signed 64-bit. Decimal allows at most 1,000 digits, including the integer zero before a fraction, and 128 fractional places. No exponent, leading plus, leading integer zeros, negative zero, trailing fractional zeros or whitespace. Compare and calculate without binary floating point. Division rounds half away from zero to at most 18 fractional places. Wire `null` is not a numeric zero. JSON within a JSON column, raw source files, structural numbers (counts, sequence and order keys) and classic v2 values do not change. Cursors and decoded event buffers cannot cross profiles. Row display results remain strings or null. Use the advertised filter operators (`is`, `>=`, `empty`); formula function IDs are not filter operator aliases. Only an errored computed cell matches `formula_error`.

`ProjectedColumnCreateInput` and `ProjectedColumnUpdatePatch` exclude formula-bearing variables. Classic signatures remain source-compatible. Types do not filter arbitrary runtime keys; serialize only owned write fields and enforce computed-cell rejection on the server. Formula registry limits count root depth (32), node occurrences (256) and UTF-8 bytes per decoded string literal (4,096).

### Host boundary

`DatabaseTableGrants` describes table access separately from protocol support, document editing and permission to create a table. The server remains authoritative at each call and on event delivery. `DatabaseImportWizardProps` is a **type**, not a component export: `bridge`, the independent pre-table grant `canImport`, and `onSelect(table: TableRef)` are the proposed host seam. A catalog can navigate on success; a block host must recheck the document grant and the original mounted block before linking. Neither preview nor background completion selects an unrelated block. No router, parser, transport or job store belongs to the package.

`Column.formula` and `RowWire.cellErrors` are optional read metadata. `Reversible` contains only `{ reversible: true }`. Fetch credentials with `history.getInverse` in the originating session, even when recovering a receipt from `getOperationStatus`; never put credentials in the shared receipt, status or feed. Private view invalidations have no public payload or sequence number.

Preview column nullability is the effective published constraint. An invalid required cell discards the row; only skipped cells in retained rows count toward `skippedCells`. A parser enforces both its uploaded and expanded byte budgets while reading, independently of ordinary request size. On a private watch, read the initial view list only after registration acknowledgement and reread after reconnect acknowledgement. The origin does not receive its own private invalidation. The body revision governs view save/delete; disagreeing context is `validation/revision_mismatch`, a stale revision is `conflict`.

An inaccessible private ID or hidden table is indistinguishable from missing (`not_found`, no reason). Denied writes to visible resources use `forbidden/permission_denied`. Translate only allowlisted safe error fields into the public error. `originSessionId` is a client-instance correlation ID, not authority to fetch inverse data. Unrepresentable events, missing origins and missing receipts become `invalidate` frames with the original transaction chain. An expired receipt becomes null, even on duplicate delivery; deduplicate by sequence, not by comparing payloads. Complete public frames and separate private responses are included in the live/recovery vectors.

## Local adapter check

From the repository root, build and pack the exact local candidates together. A directory for local outputs must already exist:

```sh
make build
npm pack -w docblocks-core -w docblocks-react-ui --pack-destination "$OUT"
node --test test/packaging/dbx*-vectors.test.mjs
npm run test:packaging
```

Install **both local tarballs** into an isolated consumer, not a released package with the same version number. Compile its adapter against `DatabaseBridge` imported from the package root. The packaging gate checks the installed declarations with strict Bundler and NodeNext resolution.

The manifest is available at `docblocks-react-ui/conformance/dbx-v1/manifest.json`, and each `X01.json` through `X08.json` is available under the same prefix. Record the manifest's `revision`, `fixtureRevision` and `sha256` together with the package commit. The digest covers the concatenated raw file bytes in manifest order. Each case supplies setup (`given`), calls or ordered scenario steps (`when`), and observable projections (`then`). Symbolic references bind generated IDs, cursors and receipts from earlier calls; expected projections are not complete wire responses. Literal tuples in the scalar formula cases expand to typed AST nodes. The fixtures cover legacy negotiation, imports, conversions, formulas, views, boards, live replay and recovery respectively.

The manifest check verifies integrity and structure, **not** adapter behavior. Behavioral conformance requires running the scenarios against the adapter, its authoritative DTOs and both UI surfaces. The decimal wire encoding, rounding and NULL cases are candidate expectations; they do not change baseline v2 wire semantics.
