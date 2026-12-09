---
"docblocks-core": patch
---

Ignore zero-byte updates and empty Yjs diffs in `WsSyncProvider`. They no longer trigger a full document update when the socket reopens.
