---
"docblocks-react-ui": patch
---

The grid's column widths are fixed: a column without a committed width
stands the 160 px default track (the content width is the tracks' sum — a
wider table scrolls horizontally, a narrower one never stretches), and the
trailing rail (the rows' menu / the add-column cell) stays pinned at the
scroller's right edge while the columns scroll under it.
