---
"docblocks-react-ui": patch
---

The shape's inline text edit keeps its session under the page-frame block's
window: the window's inert copy of the surface re-provided no text-edit
session, so the copy of the same shape rendered its own editor and took the
focus from the live one (the blur closed the session). The inert layer
re-provides an empty session now — the copies render the committed text only.
