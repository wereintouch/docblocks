---
"docblocks-react-ui": minor
---

The frozen columns' interactions: the header menu gains the pin / unpin
item (the same write as the columns popover, the system roles included),
the frozen group keeps its sticky seat while a column is dragged (the
parting preview rides over the sticky position instead of replacing it),
and pinning or hiding a column drops the columns popover's stale drag
draft, so a column never stands in both the frozen and the unfrozen list.
