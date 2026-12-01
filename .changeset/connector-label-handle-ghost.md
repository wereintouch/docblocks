---
"docblocks-react-ui": patch
---

The connector's label edit stands over the selected line's endpoint handles:
the double-click near an endpoint resolves the handle's hit circle (the DOM's
top), which read as empty canvas and opened the ghost text block. The ghost's
entry now requires the point's geometry to resolve no canvas object.
