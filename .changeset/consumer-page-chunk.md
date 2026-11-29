---
"docblocks-react-ui": patch
---

The page chunk size is the consumer's default: the grid no longer sends a
hardcoded `limit` on its reads — the query's optional `limit` stays absent
(the consumer's default page applies; the negotiated `maxPageSize` remains
its ceiling) and the client paginates to the tail over the opaque cursor.
