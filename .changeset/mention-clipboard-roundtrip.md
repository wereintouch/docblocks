---
"docblocks-react-ui": patch
---

The mention chip survives the copy → paste round trip: the clipboard's html
carried the chip's kind but not the target's id, and the rich paste's
whitelist dropped the chip's span to plain text. The payload carries
`data-mention-id` now, and the paste re-stands the mark over such a span
(the chip's own `data-mention-kind` spelling included); a span without an id
or with an unknown kind degrades to its text.
