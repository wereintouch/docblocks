---
"docblocks-react-ui": patch
---

The number cell's edit input stands a text field over `inputmode="decimal"`:
the caret is observable, so the minus stands only where the value stays a
valid number (a mid-value minus never enters — the value and the caret stand
put instead of the field blanking over the restore) — the browser's spin
buttons' suppression stands removed with the `type="number"` stand.
