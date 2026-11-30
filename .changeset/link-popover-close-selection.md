---
"docblocks-react-ui": patch
---

The link popover's close restores the text selection: the address input's
focus collapsed the browser selection, so the Escape (and every other close
of the popover) left the reader without the highlight and without the copy
payload. The close now re-seats the DOM selection from the editor's own
selection, and the focus park takes no scroll.
