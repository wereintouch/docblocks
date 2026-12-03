---
"docblocks-react-ui": patch
---

Fix the number cell's edit input: a character the column rejects no longer
blanks the field (the commit could null the stored cell), the typed fraction
stops at the column's `decimals`, the minus stands only where the column
allows it, and a pasted fragment is filtered to its valid stand.
