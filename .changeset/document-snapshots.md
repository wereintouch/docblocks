---
"docblocks-core": patch
---

Reject invalid document IDs, creation dates and geometry patches before writing. Snapshot exports use deterministic key order for inline database rows and cells. Moving a row to its current position no longer sends an update or creates an undo step.
