# Optional database bridge extensions

DBX/1 is an **adapter contract candidate** on top of `DatabaseBridge` protocol 2. This package exposes declarations, a capability descriptor and test vectors. The editor, standalone grid and playground do not implement these features yet. Do not advertise them or return computed columns to this UI. Before enabling computed schemas, require a compatible client or negotiate a safe projection. Even with a compatible client, the server must reject every ordinary write to a computed column.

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

### Host boundary

`DatabaseTableGrants` describes table access separately from protocol support, document editing and permission to create a table. The server remains authoritative at each call and on event delivery. `DatabaseImportWizardProps` is a **type**, not a component export: `bridge` and `onSelect(table: TableRef)` are the proposed host seam. A catalog can navigate on success; a block host must recheck the document grant and the original mounted block before linking. Neither preview nor background completion selects an unrelated block. No router, parser, transport or job store belongs to the package.

`Column.formula` and `RowWire.cellErrors` are optional read metadata. `Reversible` contains only `{ reversible: true }`. Fetch credentials with `history.getInverse` in the originating session, even when recovering a receipt from `getOperationStatus`; never put credentials in the shared receipt, status or feed. Private view invalidations have no public payload or sequence number.

## Local adapter check

From the repository root, build and pack the exact local candidates together. A directory for local outputs must already exist:

```sh
make build
npm pack -w docblocks-core -w docblocks-react-ui --pack-destination "$OUT"
node --test test/packaging/dbx-vectors.test.mjs
npm run test:packaging
```

Install **both local tarballs** into an isolated consumer, not a released package with the same version number. Compile its adapter against `DatabaseBridge` imported from the package root. The packaging gate checks the installed declarations with strict Bundler and NodeNext resolution.

The manifest is available at `docblocks-react-ui/conformance/dbx-v1/manifest.json`, and each `X01.json` through `X08.json` is available under the same prefix. Record the manifest's `revision`, `fixtureRevision` and `sha256` together with the package commit. The digest covers the concatenated raw file bytes in manifest order. Each case supplies setup (`given`), calls or ordered scenario steps (`when`), and observable projections (`then`). Symbolic references bind generated IDs, cursors and receipts from earlier calls; expected projections are not complete wire responses. Literal tuples in the scalar formula cases expand to typed AST nodes. The fixtures cover legacy negotiation, imports, conversions, formulas, views, boards, live replay and recovery respectively.

The manifest check verifies integrity and structure, **not** adapter behavior. Behavioral conformance requires running the scenarios against the adapter, its authoritative DTOs and both UI surfaces. The decimal wire encoding, rounding and NULL cases are candidate expectations; they do not change baseline v2 wire semantics.
