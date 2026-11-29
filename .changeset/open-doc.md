---
"docblocks-core": minor
---

Add `openDoc({ id })` for opening an existing document: the doc starts with a
completely unwritten CRDT state, so `attach` sends no bootstrap and an
unchanged document gains no version on the server. Until the first sync the
reads are empty and `doc.meta.id` reports the opened id — a JS-side stand, not
document data, which the incoming `meta.id` supersedes. The document belongs to
the synced state: a local write before it arrives is rejected with
`InvalidOperationError`. `createDoc` keeps seeding a new document, and its
session still bootstraps with the full local state.
