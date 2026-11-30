---
"docblocks-core": minor
---

The table's `columnWidths` read stands the widthless case: a table with no
stored width entries (the import / the paste / the widthless insert's stand)
reads no `columnWidths` attr (absent in the snapshot and in `toJSON`)
instead of the default-filled positional array (absent key = the 100 px
`DEFAULT_TABLE_COLUMN_WIDTH`). A stored entry keeps the full derived array
(absent keys = the 100 px default). `insertBlock("table")` without
`columnWidths` and `insertTableColumn` / `removeTableColumn` write no width
entries — a widthless table stays widthless over column adds / removals.
`setTableColumnWidth` with an equal value remains a zero-byte no-op.
