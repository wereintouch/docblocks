---
"docblocks-react-ui": patch
---

The Enter's stand over a multi-line paragraph (the text carries soft line
breaks): over a non-empty caret line (the middle, the start, or the end of
the line) the gesture is the soft line break (the Shift+Enter's parity) —
the block stands one, the text after the caret moves to the new line. On an
empty line (between two breaks, or at a break-flanked block edge) the
gesture materializes the line: the text before keeps the block, the empty
line takes the caret as a block of its own, and the text after moves to the
next block (the breaks consumed; an absent part stands no block). Replaces
the 0.33.0's start-of-line gesture (the three-block split): the line's
start now takes the soft break, and the materialization stands on the
empty line's repeat.
