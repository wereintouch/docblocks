---
"docblocks-react-ui": patch
---

The canvas marquee no longer takes a container's box for its contents: a
container or frame is swept by the marquee's border band only (its interior
stands transparent, the press hit's parity), so a rubber band drawn inside
a frame takes the figures it crosses; a container whose members stand in
the marquee yields to them.
