---
"docblocks-react-ui": patch
---

The letter shortcuts read the physical key (`event.code`) instead of the
layout's character: over a non-US layout the same key stands another letter,
so undo/redo, select-all, the mark shortcuts, the link's mod+k, the canvas's
clipboard / mode / group keys and the database grid's copy / undo never
matched. An AltGr letter (Ctrl+Alt+key on the layouts that stand it) is
character input and stands no shortcut; the typed triggers (the slash, the
mention) stay the character's.
