---
"docblocks-react-ui": patch
---

The editor store resyncs over the document's snapshot right after the mount
subscription: a change committed between the render (the store's seed) and
`doc.onChange` was invisible to the store, so an editor mounted over a
document whose state lands in that window could stay blank. An unmoved
document stands a no-op, and an unchanged block keeps its reference.
