---
"docblocks-react-ui": minor
---

The empty page's input stand: a full-document empty page (the edit mode)
stands a visible, focusable caret home (the command-palette placeholder's
affordance) while the root holds no blocks, so a newly created or peer-emptied
document is editable again. The arrival stands nothing — the untouched doc
gains no block and no version (the no-phantom-version invariant holds). The
first gesture (the click over the stand, or the first input over a pure
container position) materializes the first paragraph: a fresh id (the
reserved `${docId}-tail` stays free for the trailing-paragraph guarantee, so
a later non-text tail still stands its editable trailing line) and seats the
caret in it; the stand unmounts over the real block's row. The read-only
empty page stands no stand.
