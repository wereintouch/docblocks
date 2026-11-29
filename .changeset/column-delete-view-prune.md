---
"docblocks-react-ui": patch
---

Deleting a column prunes the block's view before the bridge call: the filter
conditions (and the groups left empty), the sort keys, the column-order /
hidden entries and the positional width leave the view in the same action (a
failed delete rolls the prune back), so the delete's refetch never sends the
deleted column. The rendered filter / sort also derive over the live schema.
