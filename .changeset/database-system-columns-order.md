---
"docblocks-react-ui": minor
---

The system columns (`Column.system` `id` / `created` / `updated`) order,
move, hide, and delete as the table's state instead of standing pinned
last. The stored `columnOrder`, the frozen list, and the columns popover
keep the role's seat; the header menu's delete stands the consumer's hide
(the role leaves the wire schema), and the add-column menu lists the roles
the schema does not carry (the pick shows the role at once through
`createColumn` carrying `system`). The rename, the options' edit, and the
cell edits stay denied.
