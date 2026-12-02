---
"docblocks-react-ui": patch
---

The mention chip at a block boundary now stands a zero-width caret seat: a
click into the line's space next to the chip (or over the left half of a
leading chip) stands the visible caret at the chip's edge instead of the
line's far end, and Backspace / Delete at that position removes the whole
mention run atomically (no zero-width character residue in the document).
