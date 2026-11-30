---
"docblocks-react-ui": minor
---

The canvas's floating toolbars stay inside the canvas's visible area: the
shape, canvas-text and container toolbars flip below the box when the box
stands too close to the canvas's top edge (the above-the-box stand left the
canvas and landed under the consumer's header, where no press reached it)
and clamp inside the canvas's width. The toolbars themselves render
unpositioned — the canvas view owns their placement.
