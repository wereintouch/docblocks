---
"docblocks-core": patch
---

Preserve future block attributes during JSON and binary round trips. Concurrent first edits to distinct block attributes and independent changes to an existing rectangle now retain both writers’ changes.
