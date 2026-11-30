---
"docblocks-react-ui": minor
---

The connectors bend: the line's toolbar adds a waypoint at the route's
middle segment, the waypoint's dot drags the route's corner (one
`updateBlock` on the release — the endpoints stay the block refs, the route
re-derives through the stored points), and the dot's double-click removes
the point (an empty route drops the attr). The route stands the stored
`points`, so it persists over the wire, the reload and the undo.
