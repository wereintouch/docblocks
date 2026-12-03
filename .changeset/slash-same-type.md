---
"docblocks-react-ui": patch
---

The slash menu's same-type pick (the command's type and attrs equal the
block's) strips the trigger phrase and seats the caret at the slash — the
former no-op left the "/query" text in the block. A phrase that was the
block's whole text leaves an empty block of the same type.
