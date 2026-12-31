# docblocks-react-ui

React rendering and editing layer for the docblocks headless document
engine. The data model, the editing commands, and the sync live in
[`docblocks-core`](https://www.npmjs.com/package/docblocks-core); this
package renders the document and provides the editing surface
(caret/selection, keyboard, clipboard, block renderers, presence overlay).

## Install

```sh
npm i docblocks-react-ui docblocks-core
```

Peer dependencies: `docblocks-core`, `react` (19), `react-dom`, and the
required peers `framer-motion` (the Editor's page view is the motion row
layer — the drag-reorder + the layout animations), `mermaid` (the
`./mermaid` subpath's renderer), and `pdfjs-dist` (the `./pdf` subpath's
preview) — the install must carry all of them (npm enforces the required
peers). The package's own runtime dependencies (zustand, the Radix
primitives, the shared ui runtime set) are declared, so a plain `npm i`
is the whole install.

The package is ESM-only (`import`, not `require`); it stands Node
`^22.22.2 || ^24.15.0 || >=26.0.0` (the `engines` field).

## Quick start

The minimum is a core `Doc` wrapped in an `EditorProvider` and the
stylesheet import:

```tsx
import { DocHeader, Editor, EditorProvider } from "docblocks-react-ui";
import "docblocks-react-ui/styles.css";

import { useState } from "react";

import { createDoc } from "docblocks-core";

const doc = createDoc({ id: "my-doc-id" });

function App() {
  const [view, setView] = useState<"page" | "canvas">("page");
  return (
    <>
      <DocHeader doc={doc} view={view} onViewChange={setView} />
      <EditorProvider doc={doc}>
        <Editor view={view} />
      </EditorProvider>
    </>
  );
}
```

The `styles.css` side-effect import stands the standard bundler's ambient
`*.css` module declaration (shipped with the Vite / CRA / Next.js templates);
a bare `tsc`-only setup needs a one-line `declare module "*.css"` shim.

Canvas editing uses a 10-world-pixel grid and 20-pixel dot spacing. Ordinary
boxes have grid-aligned centers and dimensions in multiples of 20; freehand
pen strokes align their centers without resizing their recorded geometry.
Dragging to create a shape, frame, or container fixes the starting corner at the
nearest grid point. Holding Shift constrains the box to a square without moving
that corner. A click centers a default-sized item at the snapped point instead.
Connector free points and route points align to the grid, and edge anchors
use grid-spaced positions along their sides. Paste translates copied geometry
and connector routes together, remaps internal references, and turns external
references into free endpoints. It is one undoable edit.

Grouping a selection creates a grid-aligned container around its members.
Connectors can attach anywhere along a group edge and follow the group as it
moves or resizes. The nearest edge wins; where a figure shares the group’s
edge, the connector attaches to the figure. Ungrouping leaves the attached
endpoints at their last positions; undo restores the group and its connections.

Entering an editable canvas repairs existing off-grid geometry and connector
routes in one synced maintenance transaction without an undo step. An already
aligned document makes no write; view and published modes do not repair it.
Consumers storing snapshots or updates should persist this maintenance update;
no JSON format migration is required.

- `EditorProvider` owns the per-instance editor state (the store projection
  of the doc, the selection view, the subscriptions). Multiple providers may
  coexist, each with its own doc.
- `Editor` renders the entry list. `view: "page"` (default) is the page;
  `view: "canvas"` renders the page miniature plus the root-level surfaces'
  elements on the canvas.
- `DocHeader` is a consumer-placed panel rendered in the consumer's chrome
  (outside the editor, so it takes the core `Doc` directly): the
  page/canvas switcher, the document mode's switcher (Edit / View /
  Published — consumer-controlled over the `mode` + `onModeChange` props,
  rendered over the `editor`'s access level and the callback's presence;
  the `Published` option is disabled while the `publishedDoc` prop is
  absent), the avatar, and the title — inline-editable in the edit mode
  only (the read-only modes stand the title/avatar display-only), the
  title/avatar commits are one core command each (one undo step each),
  the Escape cancels without a write. The avatar slot's content is
  replaceable over `renderAvatarContent` (the trigger, the picker, and the
  accessible names stay the package's; the read-only stands pass
  `editable: false`), and the slot is removable over `hideAvatar`. Over
  the published's stand the
  header stands the snapshot's meta (the live's meta stands off — the
  `viewer`'s `doc` is the snapshot itself; the no-snapshot stand renders
  the neutral meta, never the live one). It
  stands the standard theme tokens
  (not the `--docblocks-*` ones), since it renders outside the editor root.
- The `Doc` holds the document state, and the package holds no
  persistence — how to store and restore it: the Persistence section
  below.

## The consumer contract

Everything the editor needs from the consumer is injected as an
`EditorProvider` prop; every prop except `doc` is optional. The only
built-in default is the blob store (a shared in-memory stand — the
uploads stay in memory for the JS session, cleared on reload); the
other props degrade gracefully over their absence (the external-form
database block stands the not-connected placeholder and the `/database`
slash command is hidden without a bridge; the `sync-embed` block stands
its broken state without a resolver; the `@` stays plain text without a
mention catalog). The full props list:

| Prop                         | Contract                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doc`                        | The core `Doc` to render. Must not change after mount (a throw on change is the contract). Required for the `editor` stand; over the `viewer`'s level the doc IS the published snapshot (the security model — the reader's browser never receives the live document), and an absent stand renders the "not published yet" placeholder.                                                              |
| `provider?`                  | A core `SyncProvider` for the wire + presence. Without it the editor is a single-client document (local edits stand, nothing syncs).                                                                                                                                                                                                                                                                |
| `blockRenderers?`            | Per-type renderer overrides (see below).                                                                                                                                                                                                                                                                                                                                                            |
| `blobStore?`                 | The blob bridge for image / pdf / file blocks and the document-attributes' cover (see below).                                                                                                                                                                                                                                                                                                       |
| `blobLoading?`               | The blob loading policy: `lazy` (default) resolves a block's bytes only when it enters the viewport's preload band; `eager` resolves every block at mount. The metadata lookup always runs at mount (see Blobs below).                                                                                                                                                                              |
| `scrollContainer?`           | The element that scrolls the document when the editor renders inside the consumer's own `overflow` box instead of the page — blob loading and large-page editing controls use it as their viewport. `null` (default) stands the window. Read per render: pass a stable reference.                                                                                                                   |
| `coverPresets?`              | The cover's upload modal's preset gallery: the consumer's ready-made cover's file ids (the consumer's blob store's ids) per placement mode — the `tile` / the `center`'s set. A pick commits the id over the mode without an upload (see Blobs below).                                                                                                                                              |
| `databaseProjection?`        | Original offer for an already opened database handle. Omit for an original bridge.                                                                                                                                                                                                                                                                                                                  |
| `databaseBridge?`            | The table operations behind external-form database blocks (see below).                                                                                                                                                                                                                                                                                                                              |
| `databaseTableSection?`      | The per-table section settings: `getHeaderHeight(tableId)` + `setHeaderHeight(tableId, height)` + optional `getRowCount(tableId)` (see Database below). The grid reads the header-row height and authoritative total row count per table; a block's own header-height attr wins over the section value.                                                                                             |
| `syncEmbedResolver?`         | `(ref) => Doc \| null` — resolves a `sync-embed` block's ref to the master doc (see below).                                                                                                                                                                                                                                                                                                         |
| `embedSandbox?`              | `(src) => string \| null` — the embed iframe's `sandbox` policy. The default is the maximally restrictive one (the empty string: no scripts, opaque origin, no parent reach). An interactive or same-origin embed is the explicit grant over this policy (e.g. `allow-scripts allow-same-origin` for a trusted app whose own storage must stand); `null` stands no sandbox (a fully trusted embed). |
| `pdfPreview?`                | A first-page preview component for PDF file blocks (and legacy PDF image blocks).                                                                                                                                                                                                                                                                                                                   |
| `mentionProvider?`           | The `@` mention picker's search catalog (see below).                                                                                                                                                                                                                                                                                                                                                |
| `mentionInteractions?`       | The mention chip's hover card and click handler (see below). Without the prop, a chip click only places the caret in edit mode.                                                                                                                                                                                                                                                                     |
| `hiddenAttributes?`          | The attribute keys hidden from the document-attributes panel (the preset, custom and system rows) over every mode. Consumer session state — never document data.                                                                                                                                                                                                                                    |
| `docTags?`                   | The consumer-owned tags contract for the panel's `tags` row: the panel displays the list and reports the actions (`onTagAdd` / `onTagRemove` / `onTagClick`). Tags are never document data (see below).                                                                                                                                                                                             |
| `docDescription?`            | The consumer-owned description contract for the panel's `description` row: the panel displays the value and reports the edit over `onEdit` (the empty string stands the removal). The description is never document data. Without the prop the built-in stand reads `attributes.description`.                                                                                                       |
| `renderAttribute?`           | The per-key replacement of the panel's value zone (a preset or custom key; the `tags` and `description` rows stand out of its reach). `null` (or absent) selects the built-in editor for that key.                                                                                                                                                                                                  |
| `attributeTypePicker?`       | The replacement of the custom-attribute add flow's type picker (the vocabulary is the shared `ATTRIBUTE_TYPES` enum; absent = the built-in picker).                                                                                                                                                                                                                                                 |
| `rootBlockId?`               | Render the entry list of this block instead of the document root (the subtree view). Must not change after mount.                                                                                                                                                                                                                                                                                   |
| `commandPalettePlaceholder?` | The empty-block hint override; the default is localized (en/ru).                                                                                                                                                                                                                                                                                                                                    |
| `accessLevel?`               | The consumer's user access level (default `editor`): `viewer` forces the `published` mode (the current state is never rendered to a reader).                                                                                                                                                                                                                                                        |
| `mode?`                      | The document mode (default `edit`): `view` is a read-only live document; `published` renders the `publishedDoc` snapshot read-only.                                                                                                                                                                                                                                                                 |
| `publishedDoc?`              | The published snapshot (a hydrated core `Doc`; must not change after mount — remount over `key` for a new snapshot). The consumer owns the publish action and the snapshot storage.                                                                                                                                                                                                                 |
| `publishedCopyable?`         | The published stand's selection policy (default `false`): `true` makes the published snapshot's page text selectable and copyable — the `view` mode's parity (the editor's copy payload: marks, `@label` mentions, cross-block ranges, the table's grid serialization); the canvas world keeps the no-select stand. The consumer decides per reader. Session state — never document data.           |
| `presence?`                  | The local user's presence identity + the selection-sharing cipher (see Presence sharing below). Without the prop the editor keeps the legacy stand (the anonymous plaintext selection, always shared over the room).                                                                                                                                                                                |

Two rules for the optional props:

- **Stable references.** The values are read into the provider context per
  render; a fresh inline object re-creates the context value on every
  render and re-renders every context consumer. Module-level or memoized
  values are the contract.
- **Nested inheritance.** A provider nested inside another inherits the
  enclosing renderers, resolvers, and bridges when it supplies none of its
  own — a sync-embed's nested editor resolves its own content against the
  enclosing catalog.

### Persistence

The package holds no persistence — the document state lives in the core
`Doc`, and the snapshot / update storage is a consumer-side concern (the
non-goal list in the core README). The canonical loop: restore the doc
from your stored state, and save it on every transaction:

```tsx
import { useEffect, useState } from "react";

import { loadDoc } from "docblocks-core";

function useDocument(id: string) {
  // Restore: loadDoc over your stored encoded state (fromJSON over a
  // stored JSON snapshot).
  const [doc] = useState(() => loadDoc(readStoredState(id)));
  useEffect(() => {
    // onChange fires for every transaction (local and remote) — encode
    // the full state after each and hand it to your storage.
    const off = doc.onChange(() => {
      writeStoredState(id, doc.encode());
    });
    return off;
  }, [doc]);
  return doc;
}
```

(`doc.toJSON()` / `fromJSON` is the JSON path, `doc.encode()` /
`loadDoc` the encoded path — the core README's Doc section; a consumer
that stores incremental updates can encode them with
`doc.encodeUpdate(stateVector)`.)

### Access modes and publishing

The access level and the document mode are consumer session state (never
document data, never on the wire):

```tsx
// The editor's stand: the live document + the publish's snapshot.
<EditorProvider doc={doc} mode={mode} accessLevel={role} publishedDoc={snapshot}>
  <Editor />
</EditorProvider>

// The viewer's stand (the security model): the published snapshot is the
// only document the reader's browser receives — pass it as `doc`.
<EditorProvider doc={snapshot} accessLevel="viewer">
  <Editor />
</EditorProvider>
```

- `accessLevel: "viewer" | "editor"` (default `editor`) decides which
  modes are available: a `viewer` is always in the `published` mode (the
  current state is never rendered to a reader); an `editor` switches
  freely.
- **The security model — the reader never receives the live document.**
  The consumer hands the viewer exactly the minimum needed to render the
  published state: the published snapshot as `doc` and nothing else (no
  live document, no sync transport, no `publishedDoc` — over the viewer
  the `doc` is the snapshot). A document that was never published is no
  stand at all: the provider renders the "not published yet" placeholder
  over the absent `doc`.
- `mode: "edit" | "view" | "published"` (default `edit`): `edit` is the
  full editor over the live document; `view` is a read-only render of the
  live document (it keeps syncing — the state stays current); `published`
  renders the `publishedDoc` snapshot read-only (a nested read-only editor
  over the snapshot: its own selection, no sync transport, the snapshot
  stands static over the live edits).
- A published mode without a `publishedDoc` renders the
  "not published yet" placeholder in place of the content (the current
  state is not shown).
- Over the read-only modes the editing surfaces are off (the text inners
  are not editable, the gutter / drag / hotkeys / format toolbar / the
  table and database editing chrome / the canvas sessions and dock stand
  off); the read-only gestures keep (scroll, the embed pan / zoom, the
  canvas wheel zoom / pan). Consecutive empty text blocks render as one
  over the read-only modes (the document data is untouched).
- **Empty pages (`edit` mode only):** a new or peer-emptied document shows
  a command hint without creating a block or changing the document version.
  Clicking the hint or the blank page, typing or pasting creates the first
  paragraph and places the caret in it. The hint shares the page's editable
  surface so text cannot accumulate in a separate placeholder. Read-only
  pages do not show the hint.
- Copy: the `view` mode's text stands selectable and copyable (the
  editor's payload keeps the marks, the mentions, and the cross-block
  ranges); a native table block copies as a spreadsheet's grid (the
  `text/html` flavor is a real `<table>`, the `text/plain` one the TSV —
  the block's own selection copies the whole table). The `published`
  mode stands no selection and no copy by default (the reader gets the
  rendered page only); the `publishedCopyable` provider prop lifts the
  block per reader — the published page text then stands selectable and
  copyable over the same editor payload as `view`. The canvas world keeps
  the no-select stand in every mode. The editor root carries the resolved
  mode over the `data-mode` attribute (the styling hook; `data-readonly`
  marks both read-only modes, `data-copyable` the copyable published
  stand).
- Publishing is a consumer action: snapshot the doc state (`doc.encode()`
  or `doc.toJSON()`), persist it where the reader loads it from, and
  hydrate it (`loadDoc` / `fromJSON`) — for the `editor`'s `published`
  mode into the `publishedDoc` prop, for the `viewer`'s stand as the `doc`
  itself. The package ships no publish API and stores no publish state; the
  external database form's rows live in the consumer's table (they are not
  part of the snapshot — the inline form is document data and is). A new
  snapshot is a remount (pass it under a changing `key`).
- The `DocHeader` stands over the viewer's stand too: pass the snapshot as
  its `doc` (the viewer's switcher stays off — the `accessLevel` stands no
  `mode` stand over the `viewer` level).

### Document attributes

The `DocMeta.attributes` record is consumer-owned document metadata (the
markdown frontmatter's stand): arbitrary keys, typed values
(`string | number | boolean | string[] | MentionRef` — the id-only
`{ kind, id }` reference — `| { type, value }` over the
`ATTRIBUTE_TYPES` enum), a display order (`attributesOrder` — an
optional permutation of the keys; its absence stands the record's order),
and the core's commands `setAttribute` / `removeAttribute` /
`renameAttribute` / `reorderAttributes` (one transaction each). The panel
renders over the page column as a collapsible section: the system rows
(`id`, `created`, the live `last updated` — date-only, locale-formatted),
the preset rows (`description`, `tags`, `createdBy`, `cover` — including
the `coverMode` `tile`/`center` placement and the `coverTint` frame
accent, `status`, `publishedAt`), and the custom rows (added at the
list's tail over the type picker + the name's draft; a typed row's
initial form stands over the picked type). The custom rows are
drag-reorderable (the commit — one `reorderAttributes` command, one
undo step). The read-only modes render the rows display-only.

The panel is consumer-decoupled over the `EditorProvider` props:

```tsx
<EditorProvider
  doc={doc}
  // Hide the listed keys (the system, the preset or any custom key)
  // from the panel over every mode (edit, view, and published).
  hiddenAttributes={["cover"]}
  // The tags' consumer contract (the document never stores tags).
  docTags={{ tags: docTags, onTagAdd, onTagRemove, onTagClick }}
  // The description's consumer contract (the document never stores it;
  // without the prop the built-in stand reads `attributes.description`).
  docDescription={{ value: description, onEdit: commitDescription }}
  // The consumer's value-zone renderer over a key (null / absent = the
  // built-in editors).
  renderAttribute={({ key, value, onChange, onRemove, readOnly }) =>
    key === "owner" ? <OwnerPicker value={value} onCommit={onChange} /> : null
  }
  // The consumer's type-picker UI over the add popover (absent = the
  // built-in picker).
  attributeTypePicker={({ value, onChange }) => <MyTypePicker value={value} onChange={onChange} />}
  // The consumer's cover preset gallery (the file ids per placement mode;
  // a pick commits the id without an upload; absent = no grid).
  coverPresets={{ tile: ["cover-1", "cover-2"], center: ["cover-3"] }}
></EditorProvider>
```

Every customization value is read per render into the provider context:
pass a stable reference; a nested provider that supplies none inherits
the enclosing one.

### Document import

`importDocument` fills a FRESH document (the empty root) from a markdown
or HTML payload — the consumer's pre-attach write (the content stands in
the first full-state bootstrap the sync attach sends, so the first wire
sync persists it):

```ts
import { importDocument } from "docblocks-react-ui";

import { attach, createDoc } from "docblocks-core";

const doc = createDoc({ id: "new-doc-id" });
importDocument(doc, rawMarkdown, "markdown"); // one transaction: one undo step, one wire update
attach(doc, provider);
```

- `kind: "markdown" | "html"` — the paste parsers' shared materialization
  (the same typed block / table / runs writes the paste pipeline uses);
- HTML paste and document import materialize each native table as a populated
  new table through core's `insertTable` command;
- an HTML table's `colspan` / `rowspan` lands as the data model's merged
  regions — the anchor cell carries the spans, the cells a region covers
  stand absent from their rows. A malformed span (a non-integer, below 1,
  an overlap with another region, a span past the last row) degrades to the
  span the grid fits; the parse never throws and the same payload always
  imports the same document. The markdown path carries no merged cells (GFM
  cannot express them);
- a table imported from markdown / HTML stores no `columnWidths` — the
  renderer auto-sizes a table with no stored widths: the columns stand the
  first row's text (one line, the 50 px minimum) stretched proportionally
  to the page column's content width, and the first seam resize
  materializes the layout (the stored `columnWidths` from then on). A table
  with stored `columnWidths` stands them un-stretched;
- an empty or whitespace-only payload is a no-op (no transaction);
- a non-fresh document (the root has children) throws the typed
  `ImportDocumentError` — the import fills the root, it never appends;
- a standalone markdown image line (`![alt](src)`) is dropped, the same
  stand as the HTML paste's `img`: the data model's image source is an
  opaque blob-store key, and a payload carries no bytes to store under one
  (an imported image becomes a real `image` block only through the
  consumer's upload);
- the markdown's YAML frontmatter (a leading `--- … ---` fence, a hand-
  rolled subset) is stripped before the blocks' parse and mapped to the
  meta over the fresh document: `title` → the doc's title, the known
  keys → the attribute's presets (`author` / `created_by` →
  `createdBy`, …), the unknown keys → the custom attribute keys; a
  frontmatter without a body is a meta-only import. The reserved
  `__proto__` key is dropped (the entries live in plain objects).

To run the table import benchmark from the repository root, build the packages
first, then run:

```sh
make build
node packages/react-ui/bench/table-import.mjs [size] [plain|merged]
```

The optional size is an integer from 2 to 100 (default 50); the table kind
defaults to `plain`. Supply a size before specifying a kind.

### Sync and presence

The transport is a core concern: create the doc, build a provider, attach
them, and pass both to the provider:

```tsx
import { Editor, EditorProvider } from "docblocks-react-ui";

import { useEffect, useMemo } from "react";

import { WsSyncProvider, attach, createDoc } from "docblocks-core";

const doc = createDoc({ id: "room-1" }); // a new document; an existing one — openDoc({ id })

function App() {
  const provider = useMemo(() => new WsSyncProvider("ws://my-server:5199/room-1"), []);
  useEffect(() => {
    void provider.connect();
    const session = attach(doc, provider);
    return () => {
      session.detach(); // detach before the transport closes
      provider.disconnect();
    };
  }, [doc, provider]);
  return (
    <EditorProvider doc={doc} provider={provider}>
      <Editor />
    </EditorProvider>
  );
}
```

- `attach` bootstraps the session (it sends the full local state first,
  then routes local transactions out and remote updates in); detach it on
  unmount. A doc with no state at all — one opened with `openDoc({ id })` —
  sends no bootstrap: opening an existing document is the server's state
  arriving, not a local seed pushed into the room, so an unchanged document
  gains no version. The opened doc's reads are empty and its writes throw
  until that state lands.
- `WsSyncProvider` uses the standard y-websocket wire and accepts
  `options: { token?, webSocketImpl?, maxPendingBytes?, maxFrameBytes?, onInitialSync?, onFrameTooLarge? }`.
  `connect()` signals socket open and sync step1 sent, not initial sync completion.
  `onInitialSync` runs after the first step2 reply is applied on each connection.
  The incoming `maxFrameBytes` limit defaults to 16 MiB. An oversized message
  is not applied, even in part: the provider closes the connection before
  calling the optional `onFrameTooLarge({ frameBytes, maxFrameBytes })`.
  Reconnect explicitly; if the snapshot exceeds the limit, attach and connect
  a new provider with a higher `maxFrameBytes`.
- `maxPendingBytes` defaults to 4 MiB. Exceeding it sets the offline
  overflow flag reported by `getPendingStats`. Any object implementing
  the core `SyncProvider` interface (connect / disconnect / sendUpdate /
  onUpdate / getLocalStateVector / setAwareness / onAwareness) works in place
  of `WsSyncProvider`.
- Presence rides the provider's awareness channel: the editor publishes its
  own selection automatically (debounced) and renders the remote peers'
  carets. `usePresence()` reads the per-peer state (peer id, selection,
  `updatedAt`); staleness (dropping stale peers) is a consumer concern —
  the payload's `updatedAt` (Unix ms) is the only input.

### Presence sharing

The selection's visibility over the room is grant-gated (the privacy
stand): with the `presence` prop the grant defaults to **off** — the
selection does not publish, only the light identity frame (the roster). The
consumer flips the grant through the hook (session state — not document
data, not on the wire; it lives until the page reload or the provider's
unmount):

```tsx
import { usePresenceSharing } from "docblocks-react-ui";

function ShareControl() {
  const { sharing, setSharing, peers } = usePresenceSharing();
  // sharing: "off" | "everyone" | string[] (the local grant — the full
  // information stands over the sharer's pane: what is shared, and to whom)
  // setSharing(mode) — a no-op over the read-only modes; a targeted grant
  // requires the presence prop's userId + crypto (the degraded stand
  // stands a console warn, no crash)
  // peers: { peerId, userId?, name?, updatedAt, selectionVisible }[] —
  // the live roster (the identity frames are always published)
  return <button onClick={() => setSharing(sharing === "off" ? "everyone" : "off")}>{sharing}</button>;
}
```

The grant's modes:

- **`off`** — the selection never publishes (the identity frame only).
- **`everyone`** — the plaintext `selection` (the legacy wire shape — the
  peers of any version render it).
- **`[userId, …]`** (targeted) — the selection publishes as opaque
  ciphertext entries (`selections`), one per grant member, produced by the
  consumer's `PresenceCrypto` cipher. The entries carry **no target id**:
  a recipient tries each entry with its own `decrypt`; an unaddressed peer
  sees the sharer's identity in the roster but never the selection (and
  never learns the audience).

```ts
interface PresenceCrypto {
  /** One opaque entry per grant member (grant order; no target id inside). */
  encrypt(selection: PresenceSelection, grant: string[]): Promise<string[]>;
  /** Null when the entry is not addressed to the local user (or broken). */
  decrypt(entry: string): Promise<PresenceSelection | null>;
}
```

The library orchestrates (publish gating, the debounce, the per-peer
sequence guard over the async decrypt, the roster) and renders the
accepted selections through the existing overlay; the cryptography and
the keys are the consumer's, and the sharing's UI (the toggle, the target
picker, the indicator) is the consumer's stand over the hook — the package
ships no built-in control. Without `crypto` the targeted mode degrades
(the setter stands a no-op); `off` / `everyone` stand regardless. A
provider **without** the `presence` prop keeps the legacy stand (the
anonymous plaintext selection over the room — the 0.2.0 behavior).

### Blobs

File-backed blocks hold only consumer-owned ids: `file.attrs.fileId` for
attachments and PDFs, and `image.attrs.src` for inline images. The
document-attributes' `cover` key stands the same contract: it holds the
consumer's file id for the cover image (the banner over the editor frame's
top edge + the row's thumbnail in the attributes panel), resolved over the
same store. The upload modal's optional preset gallery (the
`coverPresets` provider prop) lists the consumer's ready-made cover's ids
per placement mode (the `tile` / the `center`'s set) over the 4-column's
scrollable grid; a pick commits the id over the mode without an upload
(the thumbnails resolve over the same store). The stored cover also drives
the editor frame's **tint** (opt-out over the `coverTint` attribute — the
absence is the default on, the explicit `false` turns it off over the
attributes panel's checkbox): the card's border mixes the cover's
alpha-weighted average color with the theme's border token (the `color-mix`
25% share — pale over the light theme, gray-mixed over the dark one). The
`useCoverAverageColor()` hook (below) exports the same average for the
consumer's own chrome — e.g. a glow over the editor's surroundings —
which stays the consumer's CSS (the package's DOM ends at the card). Bytes,
names,
and MIME types never enter the document. `BlobStore` is the only bridge
between those ids and the stored objects:

```ts
interface BlobMeta {
  name: string;
  mimeType: string;
  /** The intrinsic dimensions: the lazy placeholder reserves the aspect
   *  ratio from them (the landing shifts nothing). */
  width?: number;
  height?: number;
}

interface BlobStore {
  get(fileId: string): Promise<{ blob: Blob; meta: BlobMeta }>;
  upload(file: File): Promise<string>;
  rename(fileId: string, name: string): Promise<BlobMeta>;
  subscribe(fileId: string, onChange: () => void): () => void;
  remove?(fileId: string): Promise<void>;
  getMeta?(fileId: string): Promise<BlobMeta>;
  downloadUrl?(fileId: string): string;
}
```

- `get` rejects an unknown id; the block renders a placeholder while loading
  or when the id is unavailable (the cover banner stands absent over the
  unknown id). The library creates an object URL for the
  returned blob and revokes it on replacement or unmount. A definitive store
  rejection — the id maps to no stored object (unknown, removed, or access
  denied) — must reject with the typed `BlobNotFoundError` (the package's
  errors); the block then discards its resolved view and renders the missing
  placeholder. Any other rejection is treated as transient: a resolved block
  keeps its last successful view (no placeholder flash) and re-reads on the
  next store notification or when it re-enters the preload band.
- **The meta-only stand (opt-in):** with the optional `getMeta` member the
  blocks resolve the metadata first (a cheap head stand, no body transfer).
  A MIME the block renders — `application/pdf` for the `file` block, the
  `image/*` and `application/pdf` payloads for the `image` block — resolves
  the bytes over `get` (the pdf preview / the `<img>` stand), except for an
  image the store's `downloadUrl` serves (the next bullet); any other MIME
  stands the download card WITHOUT fetching the bytes (no `get` call, no
  object URL), the download's href standing the consumer's
  `downloadUrl(fileId)`. Without `getMeta` — or without `downloadUrl` — the
  blocks keep the legacy stand (the bytes over `get`, the object URL's
  href). Both members are optional: existing consumers and
  `createMemoryBlobStore` stand exactly the legacy behavior.
- **The direct image URL:** an `image/*` payload over a store that supplies
  both `getMeta` and `downloadUrl` renders `<img src={downloadUrl(fileId)}>`
  — the browser's own subrequest, cached natively. The library neither
  fetches the bytes nor creates an object URL: a `fetch`-resolved blob URL
  never reuses the native cache on WebKit, so every page reload
  re-downloaded the images. `getMeta` still decides the MIME and reserves
  the placeholder's aspect ratio, and `downloadUrl` serves the payload
  inline (a `Content-Disposition: attachment` response suits the download
  card only). PDF payloads stay on the bytes' path (the preview and the
  iframe read the bytes); without `getMeta` — the MIME is unknown before
  the bytes — or over an executable-scheme URL, an image keeps that path as
  well. If the browser fails to load the URL (the img's `error` event — e.g.
  the URL 404s), the figure renders the placeholder card with
  `data-state="error"` instead of a broken image; a new URL (a store change
  or a block edit) recovers the figure. The document attributes' cover stands
  the same contract: the
  banner, the row's thumbnail and the preset cells render the store's URL,
  and the intrinsic-dimension probe plus the frame's tint read that same
  URL (a cross-origin URL without CORS taints the tint's canvas — the tint
  falls back to the fetched bytes' same-origin object URL).
- **The lazy resolution (the default):** the metadata's head lookup runs at
  mount (the placeholder reserves the aspect ratio from `width`/`height`),
  and the bytes resolve only once the block enters the preload band — the
  viewport grown by the `--docblocks-image-preload-margin` token (200% by
  default, two viewport heights on each side). The blocks standing in view
  at mount resolve at once (the first screen's priority); a resolved view
  never falls back to the placeholder on a store change or a transient read
  failure (a definitive rejection, `BlobNotFoundError`, discards it), and a
  store change outside the band defers the re-read — no transfer while the
  block is away; the next band re-entry re-reads the fresh state.
  `blobLoading: "eager"` on the provider
  resolves every block at mount (the pre-lazy behavior); `"lazy"` is the
  default, and a nested provider inherits the enclosing policy.
- **The scroll container** (`scrollContainer`): the preload band and the
  first screen's measure are framed by this element when the consumer
  scrolls the document inside its own `overflow` box instead of the page —
  an element clipped by an inner scroller never intersects a window-rooted
  observer, so the band would shrink to the visible area. `null` (the
  default) frames the window; the value is read per render into the provider
  context, so pass a stable reference (and the element itself may land after
  the provider's first render — the band re-frames on it).
- The file picker accepts arbitrary files. New `image/*` uploads create an
  `image` block; other MIME types, including `application/pdf`, create a
  `file` block. PDF files render through `pdfPreview` or the sandboxed native
  iframe; other files render a card with file and download icons.
- `meta.name` is the authoritative display and suggested download name.
  Editors rename through `rename(fileId, name)`; the document JSON does not
  change and document undo/redo does not revert storage renames. The store
  notifies `subscribe` listeners after rename or replacement, so every open
  view reloads the current blob and metadata. A rejection keeps the previous
  name and displays an inline error. Read-only modes hide rename and keep
  download available.
- Consumers can also update S3 `Content-Disposition` in `rename` when direct
  storage URLs outside the library must carry the same filename.
- Without `blobStore`, the editor uses a shared in-memory store, cleared on
  page reload. `createMemoryBlobStore` is exported for consumers that want the
  same behavior in their own store composition.

### Database

For [shared and personal named views](./DATABASE-EXTENSIONS.md#named-views), supply per-table grants and the `namedViewsV1` extension on an exact projection. The standalone table supports explicit saves and private copies. A linked document block offers the common view (layout locked) and **Block view** (saved in the document). Personal views are not available in a block. Add `kanbanV1` and the `board` extension for [kanban boards](./DATABASE-EXTENSIONS.md#kanban-boards) with single-select lanes, formula cards and reversible moves.

Use [`DatabaseImportWizard`](./DATABASE-EXTENSIONS.md#host-boundary) in a catalog, or set `databaseCanImport` on `EditorProvider` to offer it in the `/database` picker. Both require a create grant and an original bridge that can open a projection with import support. Supplying `databaseProjection` enables listing and creation on the existing handle, but not inline import. Finishing an import creates a catalog table; only selecting it calls the host or links it to a document. With a confirmed `exact-v1` projection, `formulaV1`, the `formulas` extension and an explicit table edit grant (`DatabaseTable.grants` or `EditorProvider.databaseTableGrants`), editable grids also offer a [formula editor](./DATABASE-EXTENSIONS.md#formula-editor). Saving requires `reversibleEditsV1` and both private history methods. Computed cells display the bridge’s results and remain read-only.

The `database` block has two forms. The **inline** form keeps its columns
and rows in the document. The **external** form keeps only a `tableId`
reference; the schema and the rows live in the consumer's database behind
the `DatabaseBridge` (the `databaseBridge` prop) — all methods are async,
errors reject as the structured `BridgeError` (the closed `code`
vocabulary — `BRIDGE_ERROR_CODES` — + the `message` + the optional
`details`), and the package neither swallows nor
retries:

- protocol: `describeProtocol` (the version + the capabilities + the
  limits) — the client negotiates it before any use; a version /
  baseline-capability mismatch stands the `protocol_mismatch`, not a
  silent downgrade. When the original bridge implements `openProjection`,
  the standalone and embedded grids negotiate a separate [exact-v1 handle](DATABASE-EXTENSIONS.md#selecting-the-scalar-profile)
  per mount. For an already opened handle, pass the original offer as
  `DatabaseTable.projection` or `EditorProvider.databaseProjection`.
  Without this method or an explicit offer the grid requires classic protocol 2.
- catalog: `listTables`, `createTable`, `renameTable`, `describeTable`.
  The table name is a display label, never the identity: the consumer
  assigns the id and duplicate names are legal — the package derives
  nothing from a name. A consumer may reject a name by its own policy
  (a `validation` rejection with its own localized message; there is no
  `name-taken` code in the closed vocabulary).
- schema: `createColumn`, `updateColumn`, `renameColumn` (the `name` key
  of `updateColumn`), `deleteColumn`, `restoreDeletedColumn` (the
  soft-delete posture). A column patch carries the column's revision as
  `ctx.expectedRevision` (the CAS): a concurrent writer's change rejects
  the stale patch with `conflict`, and the client re-reads the schema and
  retries once over the fresh revision instead of silently overwriting
  state it never saw. An enum column's create carries the initial options
  (`enumOptions`): the consumer creates the hidden dictionary (and, where it
  keeps one, the `many` junction) inside the one operation and returns the
  ids in the created column's `reference` — `tableId` (the dictionary),
  `displayColumnId` (the option label), `colorColumnId` (the chip's color),
  `junctionTableId` (the link table). The client creates and names no
  catalog structures; the options' edits write the returned dictionary's
  rows through the ordinary batch ops. Deleting the column leaves the
  consumer's dictionary standing (the catalog is the consumer's data — its
  cleanup is the consumer's own operation).
- reads: `snapshotTable` (the sole initial load: the schema + the first
  page from one read), `queryNextPage` (the opaque keyset cursor — the
  cursor is signed by the server), `resolveRowDisplay` (the row-link
  cells' join). The page chunk size is the consumer's: the client sends no
  `limit` (the query's `limit` is optional — absent = the consumer's
  default page; `limits.maxPageSize` stands its ceiling), and paginates to
  the tail over the opaque cursor
- writes: the atomic mixed `batchRows` (the ordered `ops[]` commit as one
  transaction — the insert / update / remove / move / append stand the
  op's kinds), `undeleteRows` (one atomic operation, independent of the
  batch) — every mutation carries the `MutationContext` (the
  client-issued `operationId` idempotency key + the issue time + the
  optional CAS `expectedRevision` — its absence selects the LWW default)
- live feed: `subscribeTable(tableId, { afterSeq }, observer)` → the
  handle — the push channel (the consumer's transport: WS / SSE /
  polling); the observer stands the `commit` envelope (one transaction →
  one `seq` / `prevSeq` over the append-only per-table stream) and the
  `invalidate` (the table's stream re-anchors — the grid refetches over
  the alive subscription); the bootstrap's replay covers the
  snapshot → subscribe gap (the `afterSeq` handoff)
- reconciliation: `getOperationStatus(operationId)` — the lost-response
  stand (the committed receipt or the pending)

Without a bridge, external-form database blocks render a "database not
connected" placeholder and the `/database` slash command is hidden; the
inline-form database block (columns + rows stored in the document) renders
and edits without a bridge. Supply your own `DatabaseBridge` implementation
for external-form tables. The bridge-side helpers are exported from the
package root: `BridgeError` (the structured error type) with
`toBridgeError` / `isBridgeError` / `isBridgeErrorCode`, `newMutationContext`
(the client-issued `operationId` per op), `PROTOCOL_VERSION` /
`BASELINE_CAPABILITIES` / `validateProtocolDescriptor` (the negotiation),
`isDatabaseBridge`, and `useDatabaseTable(bridge, tableId, filter?, sort?)` —
the classic protocol 2 controller for a consumer-owned grid. This hook does not
open a projection or accept a projected handle. The filter's
utilities are exported as well: `emptyFilter`, `filterIsComplete`,
`conditionMatches` (the filter's evaluation over a row), `parseCellValue` /
`cellValueEqual` (the cell's typed comparison), and `columnAnnotation`
(the column's type annotation over the filter's value editor).

**User, rating and contact columns.** A `user` cell selects one `@mention` from
`mentionProvider.searchUsers` and stores its ID. Supply `mentionProvider` to
`EditorProvider` or directly to the standalone `DatabaseTable`. On opening,
the picker calls `searchUsers("")`. Return suggestions to show an initial list,
or `[]` to prompt the user to type a name. Only a nonempty search with no
matches shows “No users found”. The grid uses `resolveLabel("user", id)`
for display, falling back to `@id`. Without a provider
there is no user search. A `rating` stores a whole score from 1 through its maximum.
Choose the color, icon (star, heart, thumbs-up, flag or smile) and maximum (1–100,
default 5) when adding the column or editing it from the header menu. Clear a score
to leave the cell empty. `url`, `email` and `phone` preserve the entered text and
offer a separate link for recognized addresses or numbers.

**Column summaries.** In table view, choose **Calculate** under a column. Each
column can show the count or percentage of empty or filled cells, or the number of
distinct non-empty values. Numbers and ratings also offer minimum, maximum, average,
sum and median. Dates and timestamps offer earliest and latest. Choose **No summary**
to remove a calculation. The footer follows all rows matching the filter, not just
those loaded in the grid. Empty strings count as empty; zero and false count as filled.
Read-only views show saved results without editing controls. For large tables, implement
`columnSummariesV1` to return aggregates with the first snapshot; otherwise the grid
reads all matching pages when a calculation is active.

The grid's **Columns** control lists every column, restores hidden columns,
and reorders them by dragging their grips or pressing ArrowUp/ArrowDown on a
focused grip. Header drag and the popover share one full column order, and
visible column widths follow the moved column.

Column widths are fixed: a column without a committed width stands the
160 px default track (never a share of the container), and the table's
content width is the sum of its tracks. A table wider than its container
scrolls horizontally (the header and the rows share the grid's tracks, so
they scroll together); a narrower table keeps its tracks and never stretches
to fill the container. Dragging a column's right edge commits the visible
widths as the block's `columnWidths` view attr (the standalone's view patch).
The trailing rail — the rows' menu and the header's add-column cell — stays
pinned at the scroller's right edge, with the columns scrolling under it.

The header row's **height** is adjustable: dragging the lower edge of the
header row (the full-width strip over its bottom border) sets the height of
every header cell at once, with the live preview and one commit on the
release. The drag cannot go below the header's own auto height (the column
names never render clipped) and stops at a 600 px ceiling. The height has
two persistence levels: the block's `headerHeight` attr (document data —
survives the reload, reaches the other participants over the wire, undoes),
and the table-level value of the consumer's tables section (the
`databaseTableSection` provider prop, see the props table). A block's own
attr wins over the table-level value; a block without one follows the table
and falls back to the auto height. Read-only modes apply the height and
render no handle.

When the row stands taller than its single-line natural height, the column
names reflow and wrap inside the row instead of truncating to one line
(the single-line ellipsis stand returns with the auto height). A
double-click on the stretched header row (in edit mode) resets the height
to the auto stand: a block with its own `headerHeight` attr loses the attr;
a block that follows the table-level value clears it (the section's
`setHeaderHeight` called with `undefined`); a block at the auto height
performs no write.

The document block's total **height** is adjustable through its bottom-edge
handle in edit mode. The optional positive `height` attr is document data:
the release commits one `updateBlock` (one undo step and one wire update).
Without the attr the block grows naturally up to the header plus ten rows;
the resize floor is the header plus three rows, with no upper bound. The
grid scrolls inside the resulting height. The standalone `DatabaseTable`
does not read this block attr and keeps its consumer-controlled sizing.

The toolbar's total row count comes from `databaseTableSection.getRowCount`
when supplied and falls back to the loaded rows otherwise. With an active
filter, a second badge reports the loaded rows visible after filtering; this
is the current client-side window, not a server-side filtered total. The
consumer re-renders the provider when its authoritative count changes; the
grid also re-reads it after its own table mutations.

Hover over a row to highlight it and reveal its actions on the right. **Row details**
opens the row dialog. The adjacent **Row options** menu offers row actions in
editable grids. Keyboard focus also reveals each button.

The grid's **Filter** control edits a recursive and/or condition tree: one
row per condition (the field / the operator / the value over the column's
annotation, a single line), the nested groups over bordered cards, and the
conditions and the groups bound by the group's left connector line. The field,
the operator, and the values are the package's popover pickers — the native
`select` stands nowhere in the filter. Enum and row-link values pick through
the cell editors' lists (the display label on the trigger, the option's id or
the row's id in the payload); the `in` / `not in` operators over those
columns stand the same list's checkboxes with the selected labels on the
trigger and the id array on the wire (reachable over the consumer's
`operators` override — the package's default ref catalog keeps
`is` / `is not` / the emptiness checks). A boolean value stands exactly two
options and no empty entry, because a boolean cell is never null (its
catalog keeps the `is` / `is not` operators only). Number and text values keep their inputs, and
date / datetime values their pickers. The logic's labels, the operator picker,
and the boolean options stand the UI's locale (en/ru), while the filter
payload keeps its English wire operators and the refs' raw ids. Every other
default column catalog offers the applicable emptiness checks. `Apply`
commits the draft as the view's `filter` attr (the block's write stand);
`Clear` resets it. A filter change keeps the current rows rendered until the
new snapshot arrives; loading and empty states remain limited to the initial
load and the arrived result.

When creating a single or multiple row link, select a table and optionally a **Display column**. Choose **Edit link** in the column menu to change the label or restore the bridge default. The column reference stores `displayColumnId`; cells still store row IDs. The host scopes the catalog and enforces read access to each target. Select a linked chip in the grid, on a board or in row details to inspect the target row in a read-only dialog. Closing it returns to the previous card. A missing or inaccessible row cannot be opened.

Enum and row-link labels resolve from the referenced table (the option
dictionary / the linked table), loaded separately from the grid's own page.
Until that first load lands, the ref cells and the filter's value trigger
stand a skeleton instead of the raw row id; the label renders once the data
arrives, and a live refresh keeps the current labels until the replacement
lands. A loaded table that lacks the referenced row id (a deleted option or
linked row, a failed reference load) keeps the lenient raw-id display.

Deleting a column drops it from the block's view before the bridge call: the
filter's conditions over it (and the nested groups left empty), the sort keys,
the `columnOrder` / `hiddenColumns` entries and the positional width all leave
the view in the same action (one doc write), so the delete's refetch — and every
client over the doc sync — never sends the deleted column to the consumer. If
deletion fails, unchanged pruned fields are restored and newer values are kept.
Related layout fields are restored together only while their layout remains
unchanged. In read-only mode restoration waits until the same mounted grid is
editable; unmounting or relinking discards it. The rendered filter / sort also
derive over the live schema, so a stale view's residue (a column deleted
outside the grid) is never displayed or sent. In a standalone named view,
removing a column does not mark the view as edited. Existing unsaved edits
remain in the draft. Wait for the deletion to finish before deleting another
column, saving the view, or making a copy. Both save and copy omit deleted columns.

A failed write keeps its surface: the bridge's typed rejection (the
consumer's localized `message`) stands an overlay note at the grid's
lower-left corner — the layout stays untouched, the reader closes it with
the × (no auto-hide), and the machine code stands the `data-code` hook. The
note shows the consumer's message verbatim; `useDatabaseTable` exposes the
same state as `error` / `errorCode` for a consumer-owned surface.

A stale view heals on load too: a column deleted outside the grid (the
consumer's own admin tools / another bridge client) leaves the block's
filter / sort over an unknown column — the first read rejects, the client
reads the schema, drops the columns the schema no longer has (the filter's
conditions and the groups left empty, the sort keys), retries the read, and
writes the normalized view back to the block (one repair write). The
filter / sort the user sees follow the live schema, so an invalid column is
never displayed nor sent.

The toolbar's **Sort** control edits an ordered list of sort keys: each key
stands a column picker, the ascending / descending toggle, and the remove.
The keys' order is the priority (the first key is the primary one), changed by
dragging a key's grip or pressing ArrowUp/ArrowDown on it. `Apply` commits the
draft as the view's `sort` attr (one block write, undoable) and re-reads the
table over the server's sort input (`{ fieldId, direction }[]` — the contract
query's `sort`); `Clear` resets the draft to the physical order. The control
is gated on the bridge's `serverSort` capability: a bridge without it renders
the control disabled, because a client-side sort over the loaded page would
misrepresent the table. The attribute is an ordered `{ columnId, direction }[]`
(`[]` = the physical order).

When an inserted row does not match the active filter, the grid keeps it
visible with an orange outline while its initial edit session has focus. The
row leaves the filtered view when focus moves elsewhere; the bridge data is
unchanged. `useDatabaseTable` exposes this transient row as `pendingRow` and
`dismissPendingRow(rowId?)` for consumer-owned grids implementing the same
interaction.

**System columns.** A bridge column may declare a system role —
`system: "id" | "created" | "updated"` — and the grid renders it read-only.
The value is never a stored cell: the id column stands the row's `id`, the
created / updated columns stand the row wire's `createdAt` / `updatedAt`
instants (the ISO strings the consumer supplies; absent = the empty cell).
The cells stay selectable, copyable (the copy stands the display text, ready
for a spreadsheet) and sortable / filterable, but every write path skips
them: no edit session, no clear, no paste, no header rename, no options'
edit. The id
renders in the monospace font; the instants render over the UI locale and the
browser's time zone. The ordinary date and date-and-time cells use the same
locale formatter (`medium` date, `short` time — a midnight-zero value keeps
the date-only stand). The order, the pinning, and the visibility follow the
table's state like a plain column's: the stored `columnOrder`, the frozen
list, and the columns popover keep the role's seat. The header menu's delete
hides the role — the consumer's wire schema drops it (a system role takes no
physical removal) — and the add-column menu lists the roles the schema does
not carry, adding one through a `createColumn` carrying `system` (the
consumer maps the role to its own column; the request's name and type stand
placeholders). The
reference in-memory bridge (`apps/playground/src/memory-bridge/`) implements
the contract: it stamps the row instants and rejects a write to a system
column's cell. The playground's localStorage reload keeps the column roles
and the saved row instants (its restore writes them back after the create
replay — the harness's own persistence stand, not a wire operation).

**Cell selection and activation.** In an editable grid, click once to select a cell.
Click the selected cell again, at any later time, or press **Enter** or **F2** to
edit its value, open its picker, or toggle its checkbox. A double-click activates
once. System and computed cells can be selected but not edited. The separate
contact link opens directly. Drag to select a range without activating a cell;
clicking inside a range first reduces it to a single cell.

While editing a text cell, **Enter** saves and closes the editor, **Shift+Enter**
inserts a line break, and **Escape** cancels the draft. In a numeric cell,
**Enter** also saves and closes the editor. Pickers keep their own shortcuts.

Use the **arrow keys** to move the selection by one row or visible column and
**Shift+arrow** to extend or shrink it. An open editor or picker handles its own
arrows. **Escape** closes the editor and retains the selection; pressing it again
clears the selection. **Shift+Enter** on one selected cell inserts a row below it.

A multi-cell edit-mode selection opens a context menu over the right-clicked
cell: **Clear range** writes one batch, and **Delete rows** removes every
selected row in one batch. Each action has one grid-history undo step when the
bridge supports row restoration. Copy writes plain-text TSV plus the
`application/x-docblocks-database-grid` raw-value JSON flavor (the system
columns join it with their raw wire values — the created / updated instants
and the row id — while their display text stays the localized cell display);
paste uses the raw values within the same table and resolves external enum labels and unique
row-link displays from TSV. The changed cells carry a distinct paste-range
frame until the next grid interaction.

### Standalone database table

The database's UI stands outside any document as well — the
consumer-owned "tables section" (the user's tables management, not a
document block). The package ships the composable primitives; the
consumer assembles its own section (the list / the UX) over
`useTableList` and embeds the ready grid over the picked table:

```tsx
import { DatabaseTable, useTableList } from "docblocks-react-ui";

function TablesSection({ bridge }: { bridge: DatabaseBridge }) {
  const list = useTableList(bridge);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <div>
      {list.tables?.map((table) => (
        <button key={table.id} onClick={() => setSelectedId(table.id)}>
          {table.name}
        </button>
      ))}
      {selectedId !== null && <DatabaseTable bridge={bridge} tableId={selectedId} />}
    </div>
  );
}
```

- `DatabaseTable({ bridge, projection?, tableId, readOnly?, view?, onViewChange?,
className?, tableSection?, mentionProvider? })` —
  the live grid over the bridge's table id (the same data stand as the
  document block: the schema, the rows, the live events, the optimistic
  cell layer). The view's settings (`filter`, `columnOrder`,
  `hiddenColumns`, `columnWidths`, `summaries`) stand the internal state (seeded from
  the optional `view` prop at mount); `onViewChange(patch)` receives one
  patch per change for the consumer's persistence (the controlled mode
  stands absent — the state is never external). `readOnly` gates the
  editing's paths (the read-only block's parity). `tableSection` is the
  same per-table contract the `EditorProvider` takes: the header row's
  height comes from `getHeaderHeight(tableId)` and the grid's drag commits
  it back over `setHeaderHeight(tableId, height)`, so the section's value and
  the document blocks over the same table stand one height; the double-click
  reset over the stretched header clears the value (the `undefined`'s stand)
  and returns the auto height. The optional
  `getRowCount(tableId)` supplies the toolbar's authoritative total under the
  same read-on-render contract. Without the
  contract the grid renders no header handle (the header keeps the auto
  height). The standalone's grid
  stands no table-name display — the consumer's own visual element (the
  section's list / the heading) stands the name; the document block's
  grid keeps the live name + the rename over it. The sizing's stand is
  the consumer's: the grid stands the root's width (`w-full`), and the
  `className` over the root (the component's own classes stand merged
  over it) — a height-constrained root stands the grid's inner scroll
  (the unconstrained's stand is the content's height, as over the
  document's block). The component is
  self-contained: it wraps itself in the package's i18n scope and anchors
  the `--docblocks-*` token scope over its own root, so it themes
  standalone over the consumer's page (the `dark` class over an ancestor
  follows the shipped dark set — the package's `styles.css` import is the
  only requirement).
- `useTableList(bridge)` — `{ tables, loading, error, refresh, create,
rename }`: the `listTables` catalog (the system tables stand excluded —
  the contract's catalog excludes them; the hook stands no filter of its
  own), the
  `createTable` / `renameTable` mutations (the fresh `operationId` per op;
  they reject with a `BridgeError`). If the bridge changes or the hook unmounts
  during protocol negotiation, the pending write is not sent. The catalog is re-read —
  automatic over the hook's own successful mutations + manual over
  `refresh` (the contract's catalog stands no push channel).

### Sync-embed

A `sync-embed` block references another document by an opaque ref. The
consumer holds the master docs and resolves them:

```tsx
const syncEmbedResolver = (ref: SyncEmbedRef): Doc | null => (ref.docId === "master-1" ? masterDoc1 : null);

<EditorProvider doc={doc} syncEmbedResolver={syncEmbedResolver}>
  <Editor />
</EditorProvider>;
```

The renderer mounts a nested `EditorProvider` over the master (subtree
mode), so the embedded content is a fully editable doc with its own
selection and undo. `null` renders the broken state; cycles are guarded by
the ancestor-doc chain (a doc cannot embed itself transitively).

In `view` and `published` modes, the embedded document renders read-only.
Publishing the parent freezes the reference, not the referenced content:
if the resolver returns a live master, later changes to that master remain visible.
For a static publication, return the master snapshot the reader may access,
or `null` if no such snapshot is available. The read-only renderer is not
an authorization boundary.

### Block renderers

`blockRenderers` maps a block type to a consumer component that replaces
the built-in renderer for that type:

```tsx
import type { BlockRendererMap } from "docblocks-react-ui";

const blockRenderers: BlockRendererMap = {
  divider: ({ id, block }) => <div data-block-id={id} data-block-type="divider" className="my-divider" />,
};

<EditorProvider doc={doc} blockRenderers={blockRenderers}>
  <Editor />
</EditorProvider>;
```

- A type without an entry keeps its built-in renderer; a type with neither
  renders the placeholder (future block types keep working).
- Replacing a text-editable type replaces the whole block view, including
  the contenteditable and its editing affordance — a renderer that needs
  editing drives the core commands through the hooks (`useDoc`,
  `useText`, `useSelectionView`, …).
- Custom renderers should stamp `data-block-id` / `data-block-type` on their
  root: the drag and selection gestures key off these attributes.

### PDF preview

`pdfPreview` is a component that renders a PDF file block's bytes as a
client-side first-page preview. The `./pdf` subpath
provides one over `pdfjs-dist` (a required peer):

```tsx
import { PdfFirstPage } from "docblocks-react-ui/pdf";

<EditorProvider doc={doc} pdfPreview={PdfFirstPage}>
  <Editor />
</EditorProvider>;
```

The renderer receives `{ id, blockType, url, name }`: the block id, `file` for
new PDF blocks or `image` for legacy ones, the library-owned object URL, and
the store's authoritative name. It stamps `data-block-id={id}` and
`data-block-type={blockType}` on its root. Without `pdfPreview`, the block renders
an embedded native viewer and a download link to the same file. The built-in
preview offers the same fallback on failure. The link works independently of
whether the browser permits PDF embedding.

### Mentions

The `mentionProvider` prop powers the `@` mention picker: typing `@` at a
word boundary in a page text block (paragraph, heading, list item, callout,
quote — a code block keeps `@` as plain text) opens a two-section picker
(people and documents) anchored at the `@`. The provider searches its own
catalog and returns `{ id, label }` entries:

```ts
const mentionProvider = {
  searchUsers: async (query: string) => [{ id: "u1", label: "Ada Lovelace" }],
  searchDocs: async (query: string) => [{ id: "d1", label: "API Reference" }],
  // The chip's live label over the target's id (the synchronous read —
  // the consumer's cache over the catalog / the doc's meta); absent or
  // null stand the insertion-time label.
  resolveLabel: (kind, id) => labelFromCache(kind, id),
};
```

A pick replaces the `@query` phrase with the label and stands the `mention`
mark (the `kind` `"user"` or `"doc"` and the stable `id` — the id-only
stand; the legacy `label` snapshot is tolerated over the lenient read,
never written) in one transaction — one undo step. The mention renders as
an atomic, non-editable chip: the kind's inline icon (the `user`'s person,
the `doc`'s exit arrow) over the semibold, underlined label — an inline
run of the text line, no pill of its own. The chip carries the target id
(`data-mention-kind` + `data-mention-id`), so the consumer can stand a
"removed" state by id. The chip's text stands the consumer's
`resolveLabel(kind, id)` live resolution where it resolves (the rename's
live stand) and the insertion-time label (the run's text) otherwise — a
renamed / removed target never changes the document.
The doc kind's chip additionally carries the user-set display title:
the right-click's context menu (the edit mode's stand — the read-only's
stand keeps the native's menu, the user kind stands no menu) opens the
title's editor — the input's prefill over the chip's current display, the
check's / the Enter's commit, the circular arrow's reset to the default
(the consumer's live resolution). The confirmed title stands in the
document (the mention mark's optional `title` — synced and undoable) and
precedes the live `resolveLabel` in the display; the reset / the Escape /
the blur / the empty's close stands no write. Copying a mention stands the
`@label` plain text over the display (the title's stand included).
Without the prop the `@` is plain text (no picker). The mark is
non-exclusive (it composes with the other marks).

The optional `mentionInteractions` prop controls hover cards and chip clicks,
independently of `mentionProvider`. A click on a chip calls the consumer's
`onClick` in edit and read-only modes. In edit mode, call
`event.preventDefault()` to handle the click without moving the caret. An
unhandled chip click places the caret before or after the chip, depending on
which half was pressed. A click beside the chip places the caret as usual and
does not call `onClick`.

The package positions the hover card and manages its lifecycle. The consumer
provides the card content and decides what a click opens:

```ts
const mentionInteractions: MentionInteractions = {
  // The hover card's content (the consumer's design + data); null stands no
  // card for this target (e.g. the removed target's stand).
  renderCard: (mention) => <MyMiniCard mention={mention} />,
  onClick: (mention, event) => {
    if (mention.kind !== "doc") return;
    event.preventDefault();
    openDocument(mention.id);
  },
};
```

The target stands the document's `mention` mark (the core's `MentionMark`
— the `kind` and the stable `id` — the id-only stand, the optional user-set
display `title` over the writer-supported override; the legacy `label`
snapshot is tolerated over the lenient read): resolve the current data
over the `id` (the catalog, the URL) and stand the removed state
yourself — the document stores the identity (the title's display override
included). The value is read per
render into the provider context: pass a stable reference.
A nested provider that supplies none inherits the enclosing one.

### Links

The `link` mark's href stands one of four classes (the core's
`linkHrefKindOf`, exported from `docblocks-core` — the classifier the
validator, the renderer, and the click's open all stand on):

| Class      | Example                                          | The click's open                     |
| ---------- | ------------------------------------------------ | ------------------------------------ |
| `web`      | `https://example.com/page`, `//example.com/page` | a new tab (`noopener,noreferrer`)    |
| `mailto`   | `mailto:help@example.com`                        | the same tab (the mail client)       |
| `tel`      | `tel:+79161234567`                               | the same tab (the dialer)            |
| `relative` | `/docs/page`, `#section`, `./page`               | the same tab (the page's navigation) |

The protocol-relative form is an absolute URL of the reader's scheme — the
`web` class, never a relative path. Any other scheme is rejected by the
writer (`InvalidMarkError` over the semantic API) and renders as plain text
over the lenient read.

Editing: the format toolbar's link button and mod+k over a text selection
open the address popover. A typed address resolves by form — a bare domain
stands `https://`, a bare email the `mailto:` form, a phone number the
`tel:` form, the protocol-relative form the explicit `https://`; an
existing uniform link prefills the input, and an invalid address stands the
error without a write. A commit is one `setMark` (one undo step), the
remove one `unsetMark`.

A plain click on a link opens it (a press-drag keeps the selection; the
modified and middle clicks keep the browser's native stand). A right-click
on a link opens the link menu — open, copy the address, edit, remove; the
read-only modes (`view` / `published`) stand the open and the copy only. A
plain-text paste links the bare URLs and the email addresses it carries
(the code blocks keep their raw text); typed text stands plain.

### Canvas

`view: "canvas"` renders the page miniature plus the document's
root-level `surface` blocks — the shapes, the connectors, the frames,
and the canvas texts. The canvas content is document data (the `surface`
block with its child elements, each optionally carrying the `geometry`
— `x` / `y` / `w` / `h`), created in the editor (the bottom dock's
insert menu, the drag / resize / nudge / fit / draw sessions) or
programmatically through the core's block commands. The viewport's zoom
and pan are view state — they never reach the document. Drag with the right
mouse button to pan without changing tools, including in read-only mode.

Use **Image** in the dock to place a PNG, JPEG or WebP at the viewport
center. The editor uses the configured blob store, fits the image inside its
box and keeps the file ID when copying it. Drag the handles to resize it.

Select a shape with text, canvas text, a container, a frame or a labeled
connector to toggle **Bold**. Container and frame titles keep their screen
font size when the box or zoom changes; set the size on the selection toolbar.
Choose **Edit link**, select the fragment in the dialog and enter its address.
Click the linked fragment to open it. For connectors, **Connector label**
opens the editor even over another object's text. If a filled shape covers
the line, Alt-click repeatedly on the line to select it. **Arrows at both ends**
changes the markers together without changing the route.

An embedded canvas frame opens at 100% in a scrollable window. Narrowing
its page column does not shrink the contents. Hover or focus the window
for zoom controls (25–200%, press the percentage to reset) and fullscreen.
Zoom is local to each window, including in read-only modes. Fullscreen
fits the entire frame without changing the inline zoom.

### Localization

The editor's UI strings ship localized (en + ru). The language is
consumer-driven: by default the package reads the `<html lang>` attribute
(the `ru*` prefix picks Russian; the absent / unknown language falls back
to English) and follows the attribute's change at runtime (the editor
re-renders over the flip).

**Controlled locale (SSR / hydration).** For server-rendered consumers
the `<html lang>` read is unavailable on the server, so the server render
would take English while the first client render takes the browser's
language — a hydration mismatch for any `ru` document. The
`DocblocksI18nProvider` accepts an optional `locale` prop that pins the
subtree's language explicitly (the consumer passes its own resolved
locale — the same value on the server and the first client render):

```tsx
import { DocblocksI18nProvider } from "docblocks-react-ui";

<DocblocksI18nProvider locale={locale}>{/* the header + the editor */}</DocblocksI18nProvider>;
```

- The passed locale is normalized over the same rules as the attribute
  read: `ru*` → `ru`, `en*` / unknown / empty → `en`.
- A nested `DocblocksI18nProvider` without a `locale` inherits the
  outer's instance — the package's internal scopes (`DocHeader`,
  `EditorProvider`, the standalone `DatabaseTable`) keep the consumer's
  locale without threading it through each component.
- The controlled mode runs its own `i18next` instance (one per provider,
  keyed by the normalized locale — a locale change selects the new
  instance and re-renders the subtree). It never mutates the legacy
  attribute-driven instance and never touches the consumer's global
  `i18next`, so concurrent subtrees over different locales stay
  isolated. The locale is UI state only — it never reaches the document,
  the CRDT, or the transport.
- Outside a controlled provider, the provider without a `locale` keeps
  the attribute-driven behavior above.

The package runs its **own** `i18next` instance (the shipped catalogs,
`i18next` + `react-i18next` are runtime dependencies) under the
`EditorProvider`'s subtree — a consumer's global `i18next` singleton stands
untouched, and the editor's `useTranslation` never leaks into (or out of)
the consumer's setup.

Not localized (the technical stand): the code language names, the font
family / weight names, the avatar emoji picker's accessible names, and the
technical glyphs.

### Subtree view

`rootBlockId` renders the entry list of one block instead of the document
root (the block itself plus its own subtree) — the editor renders the
subtree as its own page:

```tsx
<EditorProvider doc={doc} rootBlockId={someBlockId}>
  <Editor />
</EditorProvider>
```

### Hooks

The editor state is read through the hooks over the nearest
`EditorProvider`; every hook re-renders its consumer only when the read
value actually changes (the store's reference-stability contract):

- `useDoc()` — the core `Doc`.
- `useBlock(id)` — the block snapshot (`undefined` when the block is
  missing, e.g. removed by a peer).
- `useText(id)` — the block's flattened text.
- `useSelection()` — the local view selection (the caret / range / block
  selection).
- `useSelectionView()` — the selection view (set the selection, read the
  local state; `null` before the mount effect ran and after unmount).
- `usePresence()` — the remote peers' ephemeral state (the selection +
  the `updatedAt` per peer).
- `usePresenceSharing()` — the selection-sharing grant (the session state
  - the setter + the live roster; see Presence sharing).
- `useMeta()` — the document meta (the reference is replaced only when
  the title changed).
- `useEditorContext()` — the whole provider context (the store, the
  resolvers, the access stand).
- `useCoverAverageColor()` — the stored cover's alpha-weighted average
  color (the `rgb(...)` string or `null` over the absent / the
  undecodable's stand) — the frame's tint's data and the consumer's
  surroundings' glow's source. The read stands over the cover's resolved
  URL (the store's `downloadUrl` when supplied, the object URL otherwise);
  a cross-origin URL without CORS falls back to the fetched bytes.
- `useDatabaseTable(bridge, tableId, filter?, sort?)` — the external database
  block's grid controller (a consumer-owned grid over the bridge).

### The `Editor` props

| Prop            | Contract                                                                 |
| --------------- | ------------------------------------------------------------------------ |
| `view`          | `"page"` (default) or `"canvas"` — the rendering the consumer switches   |
| `formatPalette` | The format toolbar's color swatches (default `FORMAT_PALETTE`, exported) |

### Render failure containment

Two error boundaries keep a render failure contained:

- the per-block `BlockErrorBoundary` (internal) — a failed block's render
  stands its placeholder; the rest of the document keeps working;
- the `EditorErrorBoundary` (exported) — the editor's content boundary for
  a failure outside a block's renderer (the chrome, the row layer): the
  failure note plus a retry, so the throw never unmounts the consumer's
  application:

```tsx
import { EditorErrorBoundary } from "docblocks-react-ui";

<EditorErrorBoundary
  fallback={({ error, retry }) => <MyErrorState error={error} onRetry={retry} />}
  resetKey={retryKey} // change the key to force a clean remount
>
  <Editor view={view} />
</EditorErrorBoundary>;
```

### Errors

The package's typed errors mirror `docblocks-core`'s typed command
errors: a failed prop contract, a failed blob-store lookup, or a failed
fetch throws a named class (never a raw `Error`), so a consumer can catch
by class and the error's identity survives the React boundary:

| Class                      | Meaning                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `DocBlocksUiError`         | The base class for all docblocks-react-ui errors.                                                                                  |
| `EditorProviderError`      | The `EditorProvider`'s prop contract was violated (a mount-immutable prop changed, or a required prop is absent).                  |
| `BlobNotFoundError`        | The blob store has no stored object for the file id.                                                                               |
| `PdfFetchError`            | The PDF bytes could not be fetched (a non-ok HTTP response).                                                                       |
| `CanvasPasteError`         | The canvas paste's internal invariant was violated.                                                                                |
| `UnknownSlashCommandError` | The slash command's block type is outside the known registry set.                                                                  |
| `UnhandledValueError`      | The exhaustiveness backstop: a value escaped a closed union's types.                                                               |
| `HookMisuseError`          | A docblocks hook ran outside its provider (the editor's context / the block's context is absent — the mount shape's broken stand). |

```ts
import { BlobNotFoundError } from "docblocks-react-ui";

try {
  await store.get(fileId);
} catch (error) {
  if (error instanceof BlobNotFoundError) {
    /* the file was deleted on the consumer's side */
  }
}
```

The page view renders a flat sequence with one row per block and uses the
required `framer-motion` peer for drag-reorder. Large pages keep text,
selection endpoints and block anchors mounted. New rows skip layout
transitions and mount editing controls near the viewport after scrolling
settles. Existing rows keep their state when the document grows.
For an inner scroll area pass its element as `scrollContainer`.

## Subpath exports

| Subpath                         | What it is                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `docblocks-react-ui`            | The editor, the provider, the hooks, the primitives (the entry)                                                  |
| `docblocks-react-ui/styles.css` | The compiled stylesheet: the utility layer + the token seed + the `--docblocks-*` mapping + the structural rules |
| `docblocks-react-ui/theme.css`  | The pure token seed (standard tokens + the radius scale), no utility layer                                       |
| `docblocks-react-ui/mermaid`    | The `mermaid` renderer above `code { language: "mermaid" }` blocks (peer: `mermaid`)                             |
| `docblocks-react-ui/pdf`        | `PdfFirstPage` (the first-page preview over `pdfjs-dist`; static package asset URLs support consumer bundlers)   |

The `./mermaid` and `./pdf` subpaths' wiring is opt-in (the `pdfPreview`
prop / the `code` block renderer): a consumer who skips a subpath imports
nothing of its module. The peers themselves are required installs (the
page view's framer import included).

## Theming

The editor carries no theme values in its component code: every theme-relevant
value — colors, radius, fonts, tints — is read from a CSS custom property
(a handful of structural micro-values — the drag-item shadow, small fixed
radii — are plain CSS). The token model is two-layer:

1. **Standard tokens (input).** The editor reads the standard shadcn tokens
   — `--foreground`, `--primary`, `--primary-foreground`, `--muted`,
   `--muted-foreground`, `--accent`, `--destructive`, `--border`, `--card`,
   `--popover`, `--radius`, `--font-sans`, `--font-mono` — when your
   application defines them on `:root` / `.dark` (your global stylesheet or
   a Tailwind v4 theme). All of them are optional.
2. **`--docblocks-*` tokens (mapping).** Each reads its standard counterpart
   with the shipped default as the fallback, so an app without a theme
   renders the unthemed look. The mapping is declared on the editor root
   element, which is what lets the editor follow your theme in both light
   and dark.

So a shadcn-based app needs no extra work: the editor follows the tokens
your app already defines, and the `dark` class on `<html>` flips it with
the rest of the app.

For apps without a theme, the shipped stylesheet carries the standard
token seed (light + the `dark` set), so the single import above renders
the editor and the primitives with the canonical shadcn palette. The
pure seed (without the utility layer) also ships as
`docblocks-react-ui/theme.css` — import it for the tokens alone, or copy
its values into your own theme.

**Fonts.** The default UI font (the editor's chrome + the page text) is the
self-hosted `Inter` — the `--docblocks-font-family` token reads `--font-sans`
first, so a `--font-sans` you define overrides it. The mono font (the code
block) — the `--docblocks-mono-font-family` token — defaults to the
system mono and reads `--font-mono` first. The package's self-hosted font set
(the UI font, the mono default, and the shape-text font options) is listed in
the `fonts` registry (`UI_FONT_ID` / `UI_FONT_STACK`, `MONO_FONT_STACK`,
`SHAPE_FONT_OPTIONS`).

The self-hosted font set (Inter, JetBrains Mono, Lora, Open Sans, PT Sans,
PT Serif) is licensed under the SIL Open Font License 1.1; the license text
ships with the fonts in `dist/fonts/OFL.txt`.

### Design system primitives

The package's design system primitives (Button, Checkbox, Card, Alert, … —
exported from the package entry) are styled with Tailwind utility classes.
Tailwind is a build-time concern, so the package compiles the utilities
itself and ships the result inside `styles.css` (the utility layer, plain
CSS) — no Tailwind tooling is needed on the consumer side. Three notes:

- The preflight lives in `@layer base`, so any unlayered consumer CSS
  wins over it (the `--docblocks-*` mapping and the structural rules own
  the editor area).
- The `dark:` utilities follow the `dark` class (any ancestor, the shadcn
  convention), not the `prefers-color-scheme` media query.
- The primitives reference the `z-modal` stacking utility, which is
  consumer-side: define it yourself (for example
  `@utility z-modal { z-index: var(--z-modal) }`); without it the popup
  content simply carries no z-index.

The seed section is the package's DEFAULT for the standard tokens, not a
fixed value: if you define them yourself, declare your definitions after
the `styles.css` import (same specificity — the later declaration wins) or
on a wrapper around the editor (an element declaration beats the inherited
`:root` value for everything inside it).

### Accent palettes with light and dark variants

Keep the palette and the light/dark mode independent. For example, set
`data-palette="violet"` on `<html>` to select a palette and add `.dark` to
that same element for its dark variant. Set the tokens on `<html>` so
controls rendered in portals inherit the same palette. No editor prop is
needed.

To tint controls without replacing the editor's neutral surfaces or body
text, override only the action colors and focus ring. Load these rules
after `docblocks-react-ui/styles.css`:

```css
html[data-palette="violet"] {
  --primary: #6d28d9;
  --primary-foreground: #fff;
  --ring: #7c3aed;
}

html[data-palette="violet"].dark {
  --primary: #c4b5fd;
  --primary-foreground: #2e1065;
  --ring: #a78bfa;
}
```

This changes primary buttons, checked checkboxes, and focus rings. Other
UI that uses `--primary`, such as mentions and info callouts, also follows
it. Leave `--accent` and `--accent-foreground` unchanged to keep the
existing hover colors on ghost and outline buttons. The palette does not
rewrite colors stored in the document.

### Overriding individual values

Override a `--docblocks-*` token on a selector that matches the editor
element (or a higher-specificity wrapper), for example:

```css
[data-slot="docblocks/editor"] {
  --docblocks-radius: 10px;
  --docblocks-link-color: #0b6;
}
```

Tokens without a standard counterpart (`--docblocks-link-color`,
`--docblocks-selection-background`, the callout warning colors, the mention
chip colors, shadows, sizes, and the presence tokens) are package defaults
and override the same way.

The color palette's default swatches read the `--docblocks-palette-*`
tokens (red, orange, yellow, green, cyan, blue, violet) plus the theme's
`--background` token. Unlike the editor-scoped tokens, these stand on
`:root` / `.dark` (the seed ships a brighter light set and a more muted
dark set, so the swatch follows the theme flip). Override them on
`:root` / `.dark`, or pass the editor's `formatPalette` prop (a `string[]`
of hex or `var(…)` entries) to replace the swatches outright; a picked
swatch always commits a concrete hex to the document.

### Page width

The page view renders the document's blocks in a centered column: the block
content zone defaults to a 900 px maximum width (the `--docblocks-page-max-width`
token), and the column's box adds the two gutter paddings around it (the derived
`--docblocks-page-column-max-width`). A narrower viewport renders at the full
available width — the maximum never over-constrains. The gutter (the row grip and
its quick-insert) follows the column's edge, so it stays clear of the blocks at
any width. The canvas view ignores the token: it owns its own full-bleed
viewport.

Change the width by overriding the token on the editor root (the "Overriding
individual values" pattern) — any length or percentage stands for a custom
width:

```css
[data-slot="docblocks/editor"] {
  --docblocks-page-max-width: 1200px; /* a wider content zone */
}
```

`none` stands for the full available width (the blocks span the editor's whole
width, the gutter at the viewport's edge):

```css
[data-slot="docblocks/editor"] {
  --docblocks-page-max-width: none;
}
```

### Structure

Structural styling hooks are `data-slot` attributes (`docblocks/editor`,
`docblocks/block`, `docblocks/block-content`, `docblocks/quote-rule`, …) plus
`data-block-type`, `data-list`, `data-depth`, and the per-state attributes — see
the stylesheet header for the full list. User content styling (run color /
highlight) is document data, not theme, and is applied inline.

Block anchors: the block's wrapper (and its inner editable) stand
`data-block-id` + `data-block-type`, and every page row stands the same
attributes over its own element (`data-slot="docblocks/row"`) — the block's
DOM anchor for navigating to it by id (a table of contents scrolling to a
heading).

## Further reading

The repository's `docs/` directory carries the deep reference: the
architecture in depth (`docs/architecture.md`), the `DatabaseBridge` contract
(`docs/database-bridge.md`), the data format (`docs/data-format.md`), and the
implementation notes (`docs/gotchas.md`).
