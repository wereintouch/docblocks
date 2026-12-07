---
"docblocks-core": patch
---

Harden the move and z-order reads: moveBlock now rejects a stale owner `parent` field (the block absent from the named parent's children array) with a typed InvalidOperationError before any mutation instead of deleting a wrong array index; the derived canvas zIndex now stands a fresh walk over a transaction in flight (never the transaction-primed cache), so reads inside an open doc.transact and reads after its commit see the reordered z-order.
