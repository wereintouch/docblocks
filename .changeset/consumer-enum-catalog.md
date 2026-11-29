---
"docblocks-react-ui": minor
---

The enum catalog is the consumer's structure: `createColumn` carries the
column's initial `enumOptions`, and the consumer creates the hidden
dictionary (plus the `many` junction where it keeps one) inside that one
operation, returning the ids in the column's reference (`tableId` /
`displayColumnId` / `colorColumnId` / `junctionTableId`). The client no
longer creates, names, or slug-derives catalog tables, and reads the
catalog's label / color columns by the declared ids instead of the `name` /
`color` convention.
