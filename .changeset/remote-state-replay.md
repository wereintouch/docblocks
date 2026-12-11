---
"docblocks-core": patch
---

Fix `WsSyncProvider` replay for late subscribers so it includes only updates received over the connection, not local edits that have not been received back. Offline edits still flush on reconnect.
