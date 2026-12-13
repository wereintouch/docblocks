---
"docblocks-react-ui": patch
---

Preserve arbitrary cell IDs, undo a retried column rename to the last confirmed name, and reset query state when switching tables or bridges. Reconcile late insert receipts without restoring deleted rows. Unknown bridge failures now report a generic `unavailable` error without exposing the original message or cause.
