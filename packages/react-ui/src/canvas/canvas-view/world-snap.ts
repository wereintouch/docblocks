/**
 * The canvas world's raster-grid snap: the container's centre (the world's
 * `transform-origin`) lands on a whole DEVICE pixel.
 *
 * The transforms and the layout produce a centre that is commonly a
 * fraction of a pixel: an odd container size at a 1× display, any
 * fractional device ratio, or the two-decimal pan a wheel zoom leaves. Every
 * world coordinate then lands on a fractional device position, and a stroke's
 * edges antialias over two rows at partial alpha instead of standing on the
 * grid — at a zoom above 1 the softened edges span proportionally more
 * device pixels, and the whole canvas reads as a scaled raster. The snap
 * moves the world by less than one device pixel: it is a raster-grid
 * correction, not a viewport change (the pan keeps its meaning, nothing is
 * written to the doc).
 */
import type { ScreenPoint } from "../viewport";

/** The world's translate compensation (screen px, the before-the-scale
 *  translate's own space): zero over an unmeasured container. */
function worldSnapOf(
  pan: ScreenPoint,
  container: { width: number; height: number },
  devicePixelRatio: number
): ScreenPoint {
  const snapAxis = (offset: number, size: number): number => {
    if (!(devicePixelRatio > 0) || !(size > 0)) return 0;
    const origin = size / 2 + offset;
    return Math.round(origin * devicePixelRatio) / devicePixelRatio - origin;
  };
  return { x: snapAxis(pan.x, container.width), y: snapAxis(pan.y, container.height) };
}

export { worldSnapOf };
