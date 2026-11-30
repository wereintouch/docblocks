---
"docblocks-react-ui": patch
---

The link popover opens at the selection without moving the document: the
popover's box stands at the anchor from its first frame (it no longer lays
out at the editor content's end, where the native focus scroll pulled the
whole page) and the address input takes the focus without scrolling. A long
article keeps the reader's position over the open.
