---
"docblocks-react-ui": minor
---

Replace the database filter's native selects with the package's popover pickers: the condition's field, the enum and row-link values (the cell editors' option and row lists, the display label on the trigger and the ref's id in the payload), and the boolean value — two options with no empty entry. The boolean column's catalog keeps the `is` / `is not` operators only, and its create spec sends the column non-nullable.
