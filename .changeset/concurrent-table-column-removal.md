---
"docblocks-core": patch
---

Keep tables reloadable when a row is inserted concurrently with column removal. Surviving cells keep their identity and content; undoing the removal can restore the hidden cells from binary state.
