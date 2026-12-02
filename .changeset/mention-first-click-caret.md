---
"docblocks-react-ui": patch
---

The mention chip's first click over an unfocused editor is the editing
surface's focus's entry over the plain text's click's parity: the block's
editable host takes the focus (without a scroll jump) and the caret seats
over the chip's pressed half in the same press. The chip stands no dead
zone for the first click — a click over the chip now starts editing where
a click over plain text does, and the consumer's `mentionInteractions`
`onClick` delivery stands unchanged.
