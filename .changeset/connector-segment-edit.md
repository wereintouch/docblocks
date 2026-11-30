---
"docblocks-react-ui": minor
---

The connector's bending follows the line's variant: the waypoint dots stand
the straight line only (the orthogonal and curved routes drop the stored
bends on the variant switch), and the orthogonal line stands the
drawio-style segment editing instead — a press on a straight run drags it
parallel to itself in 10-px steps, and the release commits the reader's
route as the line's stored bends (one updateBlock). A route the reader
adjusted stands custom: the automatic obstacle avoidance is off, and the
parallel runs aligned into one line merge into one piece (an empty route
falls back to the automatic stand).
