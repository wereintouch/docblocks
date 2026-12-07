---
"docblocks-react-ui": patch
---

Invalidate the pending snapshot refetch, the load-more page and the write tails' refresh on a fatal table death, and drop the dead subscription's stale deliveries, so no late response resurrects the cleared rows, cursor or revisions; the explicit retry revives the session.
