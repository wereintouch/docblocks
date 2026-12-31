# docblocks

Headless CRDT document engine built on Yjs, designed to be reused across
projects. The document is a flat block map with explicit ordering; the
engine is a set of typed commands over a `Y.Doc`, and the editing surface
is a separate React package that builds strictly on the headless core.

**Status:** the schema, engine, and React editing layer are feature-complete
(v1, the v1.1 block extensions, canvas, the flat page model); the packages
are 0.x pre-release.

## Packages

| Workspace           | npm name             | Purpose                                                                                                                                     |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`     | `docblocks-core`     | Headless engine: `schema` (format/types/validator), `core` (`Doc`, commands, transactions, undo, reactivity), `sync` (providers, `attach`). |
| `packages/react-ui` | `docblocks-react-ui` | React rendering + editing layer: provider + hooks, block renderers, caret/selection, keyboard, clipboard, presence, localization (en/ru).   |
| `apps/playground`   | (private)            | Dev harness for visual and sync testing: A/B clients on a local ws relay, inspectors, chaos controls.                                       |

Dependency budget of `docblocks-core`: `yjs` + `y-protocols` + `lib0`
only. `docblocks-react-ui` peers: `docblocks-core`, `react`, `react-dom`,
and the required peers `framer-motion` (the Editor's page view is the
motion row layer), `mermaid` (the `./mermaid` subpath), `pdfjs-dist` (the
`./pdf` subpath); its runtime dependencies are `zustand`, the shared/ui
runtime set, and `i18next` + `react-i18next` (the package's own localized
UI — the language over the consumer's `<html lang>` attribute, en + ru). The consumer-facing contracts of the React layer
are documented in `packages/react-ui/README.md`. The notable changes are
recorded in the per-package changelogs (`packages/core/CHANGELOG.md`,
`packages/react-ui/CHANGELOG.md`); the versions are managed by
changesets.

## Requirements

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` (the `.node-version` file
  pins the development runtime) and npm (npm workspaces; no other
  toolchain requirements)
- For the E2E suite only: a Playwright browser, installed once with
  `npx playwright install chromium`

## Building

```sh
npm install        # install all workspaces
npm run build      # tsdown builds, core first (the dist is ESM)
```

The `dist/` output is the consumer view of the packages: the unit tests
(sibling workspaces resolve each other from `dist/`) and the playground +
E2E suite (which consume `docblocks-react-ui` from its built `dist/`) all
need it, so run `npm run build` after a fresh clone and after any change
in `packages/`.

## Running the playground

```sh
npm run dev -w apps/playground
```

The command starts the Vite dev server on `http://localhost:5173` and,
in-process with the server, a standard y-protocols WebSocket relay on
`ws://localhost:5199`. Use the sidebar to switch between Document, Canvas,
Tables, Design System, and the demo scenarios. The center pane shows the
selected work surface. The document's right-hand panel contains consumer
controls, relay settings, and the live JSON, wire, presence, and bridge
inspectors. In Tables, the right-hand panel contains the catalog and table
controls. On narrow screens the navigation moves above the work surface
and the controls move below it.

Select **Open client B** in the debug panel to open the same room in
another tab and see edits and presence travel between clients. **Open reader**
opens the room's published snapshot. The original query URLs remain available
for deep links and test fixtures.

**Large article** (`/large-article`, or `/large-article?mode=edit`) opens a
local 7,180-block snapshot without a relay or inspectors. **Ready** measures
from the start of binary decoding to the second animation frame after the
editor commits. It includes **decode** but not fixture generation, network
time or application startup. **Reload snapshot** discards local edits and
opens the same bytes. **Run scroll** scrolls from the top at 4,000 px/s for
three seconds and reports animation callbacks per second and the 95th
percentile and maximum frame intervals. Keep the tab visible and compare
runs in the same mode, browser, viewport and build. For production timings,
run `npm run build`, `npm run build -w apps/playground` and
`npm run preview -w apps/playground`. The development server runs React
Strict Mode, which repeats mount work.

Query flags (combined freely):

| Flag               | Effect                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `?client=a\|b`     | The pane's letter (the A/B clients of one room)                                                                                                |
| `?syncUrl=…`       | The relay room url (default `ws://localhost:5199/doc-1`)                                                                                       |
| `?catalog=1`       | Seed the deterministic v1 catalog document (the visual-regression fixture)                                                                     |
| `?imports=1`       | Try the `/database` import wizard with a private in-memory job store (dev server only)                                                         |
| `?views=1`         | Enable the same imports alongside named views and kanban boards (dev server only)                                                              |
| `?views=1&large=1` | Seed Demo with 300 rows, 20 columns and 100 cards per status in the document or standalone `/tables` playground (dev server only)              |
| `?formulas=1`      | Run the formula editor demo with exact numeric strings and session-local tables (dev server only; no persistent reads or writes)               |
| `?canvas=1`        | Seed the canvas demo (a page + a surface with shapes, a canvas text, a connector) in its own room (`canvas-demo`) and start in the canvas view |
| `?heavy=1`         | Seed the heavy canvas (the synthetic grid — 5000 figures + 1500 connectors) in its own room (`heavy-demo`) and start in the canvas view        |
| `?cycle=1`         | Seed the pane's master doc with a sync-embed referencing the outer doc                                                                         |
| `?role=viewer`     | Stand the pane's viewer's access level (the read-only published snapshot — the pane holds no live document and no relay)                       |
| `?ds=1`            | Render the design-system preview panel instead of a pane                                                                                       |
| `?tables=1`        | Render the standalone database tables section instead of a pane (the `useTableList` + `DatabaseTable` over the harness's shared bridge)        |
| `?attrDemo=1`      | Wire the consumer's attributes customization over the editor provider (the `renderAttribute` / `createdBy` / `attributeTypePicker`'s demo)     |

The import demo accepts UTF-8 or Windows-1251 CSV, JSON arrays of objects, and a
subset of XLSX (stored or deflated parts, cached formula values only). Staging
checks the expanded archive and validates one sheet at a time. A preview parses
the selected sheet again. Built-in date formats 14–17 convert whole Excel day
serials in the 1900 and 1904 systems. The fictitious 1900 leap day, fractional
serials, time-only and custom formats retain their source values.

Closing the wizard does not cancel a job: reopen it on the same page to check
progress. Per owner, the demo allows four concurrent uploads and retains four
uploads for 30 minutes, four previews for 10 minutes and 12 completed jobs for
one hour. Each owner has 4,096 operation slots, including one cancellation
reservation per active job, and at most 4,096 job IDs. At capacity, new work
fails with `limit_exceeded`; recorded retries, status reads and cancellation
of active jobs remain available. Reloading discards this in-memory history.
A production adapter owns file parsing, authorization, durable jobs and atomic
publication; the UI package does not parse workbooks.

`docblocks-react-ui` is consumed by the playground from its built `dist/`
(consumer view): rebuild the packages first after a source change, or the
playground runs the stale build.

## Commands (run from the repo root)

| Command                           | Purpose                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm install`                     | Install all workspaces                                                                                  |
| `npm run build`                   | tsdown builds for both packages (core first)                                                            |
| `npm run typecheck`               | `tsc --noEmit` in every workspace + the e2e project                                                     |
| `npm run check:deprecations`      | The deprecation gate (the `@deprecated` usages the editor surfaces over the typecheck's set)            |
| `npm run check:changesets`        | The changeset's frontmatter's parse gate (a broken changeset stands the gate's failure)                 |
| `npm test`                        | Vitest unit tests per workspace (run after `npm run build`)                                             |
| `npm run test:packaging`          | The packaging gate (the tarball composition + the clean-install minimal consumer)                       |
| `npm run test:e2e`                | Playwright E2E (spawns the playground dev server itself)                                                |
| `npm run lint` / `lint:fix`       | ESLint (flat config, includes the boundary gates)                                                       |
| `npm run format` / `format:check` | Prettier                                                                                                |
| `npm run check`                   | Full local gate: lint → format → build → typecheck → deprecations → changesets → test → packaging → e2e |

The `Makefile` wraps the npm scripts for the daily loop: `make dev` (the
playground), `make check` (lint + typecheck + deprecations + changesets +
the stubbed release-recipe check, which does not publish), `make full`
(the full gate), `make unit` / `make unit-f F=<test file>` (all unit tests /
a single file), `make e2e-file F=<spec>` (a single e2e spec).
`make e2e-shard` runs Chromium against parallel playground servers. It prints a unique
local results directory for each run, with a log and a Playwright output directory per
shard. A later run does not overwrite failed-attempt diagnostics.

`make audit-local` runs the [local contract audit](docs/AUDIT.md#isolated-local-verification)
against a committed revision, without opening any host ports. This is separate
from the full test suite and does not publish packages.

The E2E suite spawns its own dev server on `:5173` (strict port): a run
with the port already occupied fails rather than silently testing a stale
build. To reuse an already-running dev server locally, set
`PLAYWRIGHT_REUSE_SERVER=true`.

## Continuous integration

GitHub Actions runs the local gate on pushes to the main branches and on
pull requests: the static, unit and packaging gates over the supported Node
versions (the `engines` floor of each major plus the current major). The
full browser suite runs on Ubuntu with Node 26. A separate Chromium job on macOS
checks the catalog screenshots and native undo. Releases use a separate
Changesets version PR on `main`; publishing is manual (`make publish`) and
requires a clean working tree, including untracked, non-ignored files.

If a publish stops after one package has reached npm, keep the versioned tree
and build artifacts. Check each intended `name@version` against the registry
and verify the published tarball integrity against the local package. Do not
repeat the bump or publish an existing version. Publish only verified missing
versions, then commit the reviewed release manifests, changelogs, lockfile, and
consumed changesets. If any existing artifact differs, stop and prepare a new version.

## Boundaries (enforced by ESLint)

- `packages/react-ui` must not import `yjs` / `y-protocols` / `lib0` or deep
  `docblocks-core/*` paths — it builds strictly on core's public API
  (`import ... from "docblocks-core"`).
- Inside `packages/core`, layers import only downward: `schema` ← `core` ←
  `sync` (no upward or cross-layer relative imports).
- Core has zero UI dependencies; the React layer is a separate package with a
  peer dependency on core, so consumers keep a single core copy.

## Layout

```
docblocks/
├─ packages/core          # npm: docblocks-core
├─ packages/react-ui      # npm: docblocks-react-ui
├─ apps/playground        # Vite + React 19 dev harness
├─ docs/                  # deep documentation (architecture, formats, contracts)
└─ test/e2e               # Playwright specs
```

## Documentation

The package READMEs cover the consumer surface; `docs/` carries the deep
reference:

- [`docs/AUDIT.md`](docs/AUDIT.md) — how to audit a checkout for security,
  data integrity, and recovery, and report findings with repeatable evidence.
- [`docs/architecture.md`](docs/architecture.md) — the architecture in depth:
  the API layers, every subsystem's contracts, the store re-render contract,
  the data & state model, the invariants.
- [`docs/data-format.md`](docs/data-format.md) — the document data format:
  the JSON shape, the block-type dictionary, the marks model, the Yjs
  layout mapping, and the versioning/compatibility rules.
- [`docs/api.md`](docs/api.md) — the `docblocks-core` public API: the three
  API layers, every command, the transport layer, and the attach/bootstrap
  semantics.
- [`docs/selection.md`](docs/selection.md) — the selection model: the
  point rule, the rebase rules, and the public selection API.
- [`docs/database-bridge.md`](docs/database-bridge.md) — the
  `DatabaseBridge` contract for external database tables.
- [`docs/gotchas.md`](docs/gotchas.md) — implementation notes: the pitfalls
  the engine and the React layer carry (CRDT registration, text DOM
  management, engine-specific selection behavior, and others).

## Compatibility

Documents carry the format major version (`v`). Additive changes within a
major — new block types, new marks, new optional attributes — never break
readers of the same major: a reader tolerates unknown block types, marks,
and attributes. Semantic changes introduce a new major version plus a
migration helper.

## Releases

Independent versions via changesets (`npx changeset`, `npx changeset
version`).
