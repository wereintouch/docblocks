---
"docblocks-core": patch
---

Keep additive geometry fields of any value shape and opaque mark values with their container type across the load/save round trips (an array no longer flattens into a numerically-keyed object), and hand out deep-copied mark values so a snapshot's nested mutation can no longer reach the document's attribute store.
