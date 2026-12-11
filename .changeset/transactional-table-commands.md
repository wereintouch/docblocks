---
"docblocks-core": patch
---

Validate initial table widths and cell placement before writing. Cross-cell deletions that cannot preserve table structure leave the text and undo history unchanged. Moving a block to its current position no longer sends an update.
