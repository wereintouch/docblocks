---
"docblocks-react-ui": patch
---

The paste's caret-block tail keeps its run structure: a paste into the
middle of a line re-inserts the text after the caret with its marks
(`link`, `bold`, `italic`, …), so the tail no longer degrades to plain
text. Both paste branches (the plain-text markdown materialization and the
rich html one) read the tail's runs before the caret block is split and
re-insert them through the per-run insertion; the single transaction and
the single undo step stand.
