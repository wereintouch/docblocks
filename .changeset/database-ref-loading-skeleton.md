---
"docblocks-react-ui": patch
---

Enum and row-link cells stand a skeleton while the referenced table's
data loads, instead of briefly showing the raw row id and then swapping to
the label (the chip's color flashed the same way). The filter's value
trigger and the pickers' lists stand the same skeleton. A loaded table
that lacks the referenced row id (a deleted option or linked row, a
failed reference load) keeps the lenient raw-id display.
