---
"docblocks-react-ui": minor
---

The table's auto-sizing stand: a table with no stored `columnWidths`
(the import / the paste / the slash insert's stand) renders its columns
over the first row's text (one line without the wrap, the 50 px minimum
floor), stretched proportionally to the page column's content width — the
table spans the content. A sum over the container stands un-stretched
(the overflow scrolls). The first seam resize (the pointer's drag or the
keyboard's step) materializes the layout: the commit stores the full width
array in one transaction, and the undo reverts to the auto stand. A table
with stored `columnWidths` stands them un-stretched (the explicit stand's
priority). The slash's Table insert now stands a widthless table (the auto
stand) instead of the fixed 100 px default widths.
