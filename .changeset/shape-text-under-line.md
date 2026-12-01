---
"docblocks-react-ui": patch
---

The shape's text double-click stands over the connector's label entry: the
double-click's target resolution reads the point's element stack (the line's
hit path stands DOM-top over a shape it paints over, so the single element's
hit test resolved the line and never the shape's target) — the double-click
over the shape's box under the line enters the shape's text edit, and the
line's label edit stands over the line's own reach.
