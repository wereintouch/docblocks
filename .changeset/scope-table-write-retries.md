---
"docblocks-react-ui": patch
---

Guard the database table's write retries: a schema conflict's re-read stays local to its operation (a late response can no longer stand over the relinked table's schema), the `expectedRevision` CAS stands only over the negotiated `cas` capability (an explicit draft pin and a column patch alike fall back to LWW on a baseline bridge), and the redo of an ambiguous create retries under the same operation id (a lost response's create stands no duplicate; settled cycles keep fresh ids).
