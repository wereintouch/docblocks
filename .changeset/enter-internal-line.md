---
"docblocks-react-ui": patch
---

Enter at the start of an internal line (the caret right after a soft line
break) stands the plain editor's empty line: the text before the break keeps
the block, an empty block takes the caret, and the caret's line and below
move to the next block. The break is consumed, so no ghost line survives in
either part.
