---
"docblocks-react-ui": patch
---

The structured same-table clipboard payload carries the system columns'
raw wire values instead of null: the created / updated cells stand their
wire instants (a pasted system time resolves into a date-and-time cell, which
previously was cleared) and the id cell stands the row id. The display text
stays the localized cell display; the paste still never writes a system
column.
