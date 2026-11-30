---
"docblocks-react-ui": patch
---

The orthogonal connector clears its own arrowhead before the first bend: the
stub along the port's normal now runs 18 canvas px (the arrow's 11 px body
plus 7 px of straight line), so a route that turns right at the figure no
longer reads as leaving the arrow's side corner — the line comes out of the
arrow's base centre and only then bends.
