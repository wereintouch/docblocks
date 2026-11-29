---
"docblocks-react-ui": patch
---

Column patches carry the column's live revision as `ctx.expectedRevision`:
a concurrent writer's change rejects the stale patch with `conflict` and the
client re-reads the schema and retries once over the fresh revision. A stale
view (a column deleted outside the grid) heals on load: the first read's
`invalid_*` rejection stands a schema read, the filter / sort are normalized
over it, the read retries, and the block's attrs are repaired.
