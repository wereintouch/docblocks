---
"docblocks-react-ui": patch
---

Stand the view-mode paste guard on the block's text inner: over the read-only modes (view / published) a paste event delivered to a non-editable inner (a residual session's stand) no longer reaches the live edit's paste pipeline — no clipboard read, no doc write; the edit mode's paste is unchanged.
