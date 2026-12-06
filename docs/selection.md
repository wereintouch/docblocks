# Selection

This document describes the selection model of `docblocks`: the selection
data model, the address rules, the rebase behavior under document
changes, the public selection API in `docblocks-core`, undo/redo caret
restoration, and the presence wire form for other clients' selections.

## Selection is view state

Selection is client (view) state, not document data:

- it is not part of the document JSON (the document format has no
  selection field);
- it never travels in document updates (CRDT updates) — `set` is a pure
  view-state mutation: no update, no undo step;
- it is not part of the document undo history, with one exception: undo/redo
  restores the local selection (the snapshot lives in the undo manager's
  meta record, not in document data — see "Undo and caret");
- other clients' selections travel only as ephemeral awareness state
  (never persisted; the backend does not store it).

The document is the shared truth; the selection is personal and ephemeral.
One view per `EditorProvider`: one `EditorProvider` creates one selection
view (the doc, the store, and the view are created together; `destroy()`
runs on unmount). Nested `EditorProvider`s (sync-embed — a different doc;
frame — the same doc) have their own selection views.

## Selection model

Types (public from `docblocks-core`):

```ts
TextPoint = { blockId: string; offset: number }   // 0 <= offset <= doc.getTextLength(blockId)

Selection =
  | { kind: "none" }
  | {
      kind: "text";
      from: TextPoint;
      to: TextPoint | null;              // null = caret
      blocks?: BlockId[];                // cross-block: an ordered chain (see below)
      reverse?: boolean;                 // drag direction (UX; rebase preserves it)
    }
  | { kind: "blocks"; ids: BlockId[]; anchorId: BlockId };
```

- `offset` is a position in the block's flattened text (runs concatenated;
  the offset boundary is `doc.getTextLength(blockId)`).
- `blocks` (text selection) is an ordered id chain: from the from-block to
  the to-block (single-block — `[blockId]`). It is engine-maintained:
  computed on `set` and on rebase; a passed chain is validated, not
  corrected (a mismatch with the computed chain throws
  `InvalidSelectionError`). The chain is a read-order (linearization)
  slice of the document between the from- and to-blocks (inclusive;
  reversed when the to-block sits "above" the from-block): any two blocks
  of the document are comparable (tree linearization). In the flat page
  model page content reads in `rootOrder` order (a contiguous segment of
  the sequence); descent happens only through structural containers:
  table rows/cells, surface children.
- `kind: "blocks"` is block-level selection: `ids` (non-empty) plus
  `anchorId` (one of `ids`). The same kind covers the page gutter
  (a siblings segment + anchor) and the canvas (ids are surface
  elements). The canvas view carries no kind of its own — canvas items
  are blocks; the canvas cursor (zoom/pan/cursor) is view state of the
  react-ui layer (the viewport), not selection data.

## Rebase

The document changes → the selection changes. Rebase is answered by core
(it owns both the change and the selection; the hook runs after the
observers' commit phase); the UI only re-renders. Remote changes are
always rebased, never restored.

The point rule (a canonical minimal delta `{ pos, inserted, deleted }`
over the old string, sorted by `pos`, delete before insert at equal
`pos` — the canonical minimal edit "previous flattened text → current
text" (LCS, with a single-hunk fallback for large regions); mark-only
changes produce no deltas):

```
o' = o - clamp(o - pos, 0, deleted) + (o > pos ? inserted : 0)
```

An insertion exactly at the caret does not move it; a deletion covering
the point holds it at the deletion's start. Offsets are then clamped to
the new block length; an inverted range inside one block collapses to a
caret at the clamped `from`.

| Event                                     | `text` (single)                                                  | `text` (cross)                                   | `blocks`                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| text insert/delete in the same block      | points by the rule; the range grows/collapses by the offset rule | from (and/or to) shifts                          | —                                                                                   |
| deletion past the end                     | clamp to `textLength`                                            | clamp                                            | —                                                                                   |
| `from > to` inside one block after deltas | collapse to a caret at the clamped point                         | collapse                                         | —                                                                                   |
| from/to (or anchor) block removed         | → `none`                                                         | → `none`                                         | anchor removed → `none`; otherwise the id drops out of `ids`; an empty set → `none` |
| block type becomes non-text (from/to)     | → `none`                                                         | → `none`                                         | —                                                                                   |
| block insert / move                       | unchanged (id-based addressing)                                  | the `blocks` chain is recomputed (linearization) | unchanged                                                                           |
| undo/redo                                 | the caret is restored (see "Undo and caret")                     | —                                                | —                                                                                   |

The "type becomes non-text" row is a defensive contract for raw
mutations (`doc.raw`): through the public commands a transition from a
contentful to a contentless type is rejected (`changeBlockType` throws
`InvalidOperationError`), so the `isTextBlock` check in rebase guards
against raw-layer edits, not against a reachable command.

Deltas are computed over the flattened Y.Text string (canonical minimal
edit, LCS with a single-hunk fallback for large regions) — the public
contract is offset-based; mark-only changes do not alter the string,
produce no deltas, and the rebase result does not depend on mark
structure.

## Public API

### Core, per view

`createSelection(doc) → SelectionView` (public from `docblocks-core`):

```ts
sel.get(): Selection                    // a fresh plain snapshot
sel.set(sel: Selection): void           // local only; does NOT mutate the document,
                                        // sends no doc-update, no undo step;
                                        // validates (below), emits ALWAYS
                                        // (even on an identical value)
sel.onChange(fn: (sel: Selection) => void): () => void   // set, rebase, undo/redo restore
sel.destroy(): void                     // idempotent; the view becomes inert: get() —
                                        // the last state, set() — DestroyedViewError
```

Validation in `set` (throws `InvalidSelectionError`, no silent fixes):

- text point: the block exists; its type carries text content
  (`BLOCK_REGISTRY[type].content`); `offset` is an integer in
  `[0, textLength]`;
- text cross-block: the passed `blocks` chain matches the computed one
  (otherwise it throws); the blocks are reachable from the root;
- blocks: `ids` non-empty, all blocks exist, `anchorId ∈ ids`.

### Cross-block operations

Selection is an explicit input argument of the UI, not hidden core
state: "replace the selection with the typed character" is
`transact(() => { deleteText(from, to); insertText(from, ch) })` — one
undo step. Cross-block operations are commands over the chain:
`doc.deleteTextRange(from, to) → TextPoint | null` (the seam where the
caret lands; `null` when no text remains in the doc) and
`doc.setMarkRange(from, to, mark)` (per-block segments, one transaction =
one undo step, one wire update):

- `deleteTextRange`: the tail of the from-block `[from.offset, end)`, the
  middle blocks (text — in full; non-text — removed whole), the head of
  the to-block `[0, to.offset)`; fully covered middle blocks are removed
  (any type; cascade applies to structural containers); an endpoint block
  is removed when its entire text falls inside the range. Same-block →
  delegates to `deleteText` (the block is not removed; the seam is the
  range's start);
- `setMarkRange`: the mark over per-block segments; per-block `setMark`
  rejects a mark in a code block, so the cross command rejects the whole
  range when at least one covered text block is code. Same-block →
  `setMark`.

### react-ui (view side)

Selection is a separate zustand store slice (caret moves do not
re-render blocks); `useSelection()`, `useSelectionView()` (`null` before
the mount effect and after unmount — read at event time). DOM-to-view
mapping (`mapDomSelection`, gesture-time push plus `selectionchange` as
an idempotent backstop; browser fact: `selectionchange` is not
dispatched for a cross-boundary `setBaseAndExtent`):

- both ends in one text block → text range (caret when collapsed);
- ends in text blocks (possibly different) → text range over resolved
  points; `reverse` from the anchor/focus order;
- an end in a non-text region (image, divider, table, …) → the nearest
  text boundary by role: the document-first end → END of the nearest
  preceding text block (or START of the nearest following one when there
  is no preceding block), the last end mirrored; boundary-end offsets
  come from the doc (`getTextLength`), not from a DOM walk;
- the range touches no text blocks → `blocks` over the affected blocks
  (the anchor is the anchor block or the first);
- inside a nested editor (sync-embed) / outside the root → `none` (a
  nested editor has its own scope);
- the activation layer of an empty table-cell / inside a `database`
  block (its own cell selection) → `none`.

The mapping does not compute the `blocks` chain — the engine fills it on
`set`.

The page is one shared contenteditable; a cross-block selection is
written with `Range` + `addRange` (`applyDomSelection`) and read from the
range's endpoints (faithful across engines — the data is correct). The
WebKit-family clamping (Safari 27 and headless WebKit 27, measured:
`toString()` serialization and the far-endpoint `focusNode` read-back
stay inside the anchor editable, and the rendered highlight does not
cross the boundary) applies only between nested/sibling editables
(table-cell mini-doc, materialized embed) — over a shared page editable
the native highlight crosses block boundaries natively in every engine,
so the page path carries no per-block selection overlay.
`Selection.toString()` clamps in every engine and remains the
serialization standard.

## Undo and caret

Undo/redo restores the local selection: every local edit (and the
undo/redo inverses — the undo manager's origin) snapshots the current
selection at transaction start (`beforeTransaction`) and stores it in the
meta record of the undo entry (a per-view symbol key). On stack-item pop
(the inversion is committed, rebase has already run) the snapshot
overwrites the rebased state (restoration wins) and emits. Remote
changes never move the caret (rebase only).

Staleness check for restoration: the snapshot is applied only when every
block it references still exists (a redo of a deletion re-deletes the
block the caret sat in — a dangling snapshot must not be applied; the
rebase result wins). A snapshot taken before the view was created (no
meta key written) is not applied — the rebased state stands.

Remount-settle resilience for redo: a redo pop (an item from the redo
stack) carries the snapshot taken before the undo (pre-undo). Over a
remounting step (type change), the forward remount loses the DOM caret,
and that snapshot is settle residue (none/blocks mapping), not the
pre-change seed. Redo then restores the seed the corresponding undo had
restored (the pre-change seed) when the item's own snapshot is not a
text selection (the view keeps `lastUndoRestored`; the fallback runs the
same staleness check).

View side: the DOM caret is re-seated and focus restored after
undo/redo; a remounted block (for example a type swap) re-seats into the
remounted inner.

A stale step after a remote deletion of an edited block (native Yjs
semantics): a stack step whose insertions were deleted by a peer stands
no-op — `undo()` consumes it (in some cases within the same call,
falling through to the next older local step — the native
`popStackItem` fall-through), the deleted block is not resurrected, the
caret snapshot is dropped by the staleness check, and the document stays
reloadable.

## Presence (other clients' selections)

Wire form (`presenceSelectionOf`, core; public type `PresenceSelection`):

```
presenceSelectionOf(selection) →
  | null                                        // kind: "none"
  | { blockId, offset }                         // caret
  | { from: { blockId, offset },
      to:   { blockId, offset },
      blocks?: string[] }                       // range; blocks = the engine chain
  | { blocks: string[] }                        // block-level (ids)
```

UX-only fields (`reverse`, `anchorId`) never travel on the wire. The
wire form is JSON-serializable (the awareness payload is
serializable).

Transport is y-protocols awareness via the direct channel
`SyncProvider.setAwareness(state)` / `provider.onAwareness(peers)`
(`attach` does not route it). In edit mode, visibility depends on the `EditorProvider` configuration:

| Configuration                                | What other participants receive                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| No `presence` prop                           | The active selection in plaintext, without a user identity.                                      |
| `presence` configured, grant `off` (default) | Identity only; `selection` is `null`.                                                            |
| Grant `everyone`                             | The selection in plaintext.                                                                      |
| Targeted grant with `PresenceCrypto`         | `selection: null` and an opaque entry in `selections` per recipient. Entries carry no target ID. |

Read-only mode does not publish the selection. `WsSyncProvider.onAwareness` delivers a `PresenceState[]`:
`peerId`, `selection`, `updatedAt`, and optional `userId`, `name`, `selections`, and `seq`.
An unrecognized selection shape is read as `null`. The publication counter `seq` lets a recipient
ignore an older decryption result that finishes after a newer publication.

Publishing (react-ui `EditorProvider`): on a change of the selection
slice — a 50 ms debounce; `null` immediately on `blur` /
`beforeunload`; window `focus` re-publishes the current selection
immediately (closing the stale-null window after blur). Reconnect:
`WsSyncProvider` sends the local awareness state on open — the payload
restores automatically. `onAwareness` delivers the list on every
awareness update — including an unchanged one (also for your own
publication); the store guard compares the serialization for reference
stability.

Staleness: the peer-entry TTL is 30 s — the built-in standard y-protocols
awareness TTL (the provider constructs `new Awareness(ydoc)` with no
custom interval). The UI hides/renders presence by list membership; the
TTL itself is a transport concern.

Room participants receive awareness frames; whether they can read a selection
depends on the sharing configuration above. Offsets → pixels is the renderer's job: core provides only the
offset and `getTextLength`. The overlay (react-ui
`PresenceCaretOverlay`): caret → caret bar; range (including
cross-block) → per-block segment boxes (the from-tail, the full
middles, the to-head; offsets clamp to current lengths; a chain block
absent from the store (stale presence) is skipped leniently); the hue is
deterministic from `peerId` (hash mod 360).

## Page gutter and canvas selection

Both surfaces use `kind: "blocks"` — one mechanism for all surfaces.

- **Page (gutter)**: multi-select is a siblings segment (shift+click /
  shift+arrow; the `anchorId` is kept while the selection extends). Keys
  over a blocks selection: Delete/Backspace — `removeBlocksSelection`
  plus a guaranteed trailing paragraph on the doc root (the caret seats
  into it), focus parks on the editor root (the undo hotkey stays
  reachable); Escape — `none`; arrows navigate a single block (a multi
  selection ignores them).
- **Canvas**: ids are direct surface children (elements). Click /
  shift-click / marquee — `toggleCanvasSelection` / the marquee union;
  Delete/Backspace — the `deleteCanvasSelection` guard (all ids are
  direct surface children) → one `transact` (each `removeBlock`, the
  core cascade for frame content) + `selection → none` + focus on the
  canvas container; a non-canvas selection fails the guard, so the page
  gestures own those paths. A page miniature (root card) is a one-item
  blocks selection (`ids: [rootBlockId]`) with a move session over it.
  The canvas cursor (zoom/pan/cursor) is viewport view state and is not
  part of the selection.
