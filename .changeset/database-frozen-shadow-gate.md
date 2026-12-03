---
"docblocks-react-ui": patch
---

The frozen group's separator shadow stands one strip along the frozen
edge over the grid's full height instead of a per-cell shadow (the seams
between the cells' shadows are gone), and the gate is the horizontal
scroll position: the leftmost position casts no shadow even when the
content overflows, while the first scrolled pixel does.
