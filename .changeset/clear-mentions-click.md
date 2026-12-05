---
"docblocks-react-ui": patch
---

Mention click handlers can prevent edit-mode caret movement with `event.preventDefault()`. This allows a single click on a document mention to open the document while clicks beside it still place the caret normally.
