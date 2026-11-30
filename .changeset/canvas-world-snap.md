---
"docblocks-react-ui": patch
---

The canvas world snaps to the device pixel grid: the container's centre (the
world transform's origin) gains a sub-device-pixel compensation, so strokes
sit on whole pixels instead of antialiasing across two rows at partial alpha.
An odd container size (an arbitrary consumer height), a fractional device
ratio, or a fractional pan no longer soften every figure's edge and every
connector line — the effect that read as a scaled raster at a high zoom.
