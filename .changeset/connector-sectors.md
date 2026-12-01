---
"docblocks-core": minor
"docblocks-react-ui": minor
---

The orthogonal connector's fixed-sectors model: the connector block gains
the optional `sectors` attr (the `{ axis, offset, from, to }` fixed runs —
the exported `ConnectorSector` type over the strict validator's tuple
check; the reader's lenient posture over the unknown attr stands). The
parallel segment drag now commits the dragged run as a fixed sector (its
carrier line — the axis + the offset) and keeps the rest automatic (the
auto links re-route around the obstacles; the fixed run stands absolute
over them); a sector whose extent collapses to zero leaves the data (the
route stands stitched, the gesture's release and the commit stand the
prune). The old `points` custom lines keep their stored-bends behavior
until the next drag commit converts them to sectors (the `points` attr
then drops). The automatic orthogonal route's selection stands the strict
total order (the length, then the bend count, then the canonical geometric
key — one deterministic winner over the equal set).
