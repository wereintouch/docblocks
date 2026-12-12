---
"docblocks-core": minor
---

`Doc.applyMaintenancePatches` now accepts filter-only repairs for linked database blocks. These repairs sync without adding a document undo step or clearing redo history. Canvas patch shapes and the JSON format are unchanged.
