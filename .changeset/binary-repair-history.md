---
"docblocks-core": minor
---

Preserve incremental text edits based on binary snapshots that require legacy nesting or table span repairs. Use `loadDoc(base, updates)` to replay an archived update log before structural migration. Restore the reading order and indentation of nested text blocks independently of their IDs.
