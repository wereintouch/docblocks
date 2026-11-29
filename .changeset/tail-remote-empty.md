---
"docblocks-react-ui": patch
---

The trailing-paragraph guard writes nothing when a remote change leaves the
page empty: the empty page is the editor's own stand, so a document opened
without content (or emptied by a peer) is not edited by the guard on
arrival. The non-empty sequence with a non-text tail keeps its paragraph.
