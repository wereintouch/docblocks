---
"docblocks-core": patch
---

Preserve concurrently inserted table columns, widths and cell content when a peer removes the last known column. If someone typed into the resulting paragraph, it stays editable alongside the surviving table. Reject foreign column IDs on sparse rows before writing. Notify canvas observers when a change to the surface order shifts a figure's derived z-index.
