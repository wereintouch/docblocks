// The canvas world's raster-grid snap: the container's centre (the world
// transform's origin) lands on a whole device pixel — the strokes' edges sit
// on the grid instead of antialiasing across two rows at partial alpha.
import { describe, expect, it } from "vitest";

import { worldSnapOf } from "../src/canvas/canvas-view/world-snap";

const EVEN = { width: 808, height: 566 };
const ODD = { width: 807, height: 565 };

describe("worldSnapOf", () => {
  it("stands no shift over an even container at a 1x display", () => {
    expect(worldSnapOf({ x: 0, y: 0 }, EVEN, 1)).toEqual({ x: 0, y: 0 });
  });

  it("shifts an odd container's centre by half a device pixel", () => {
    // 565 / 2 = 282.5 — the world would stand every line on a half pixel.
    expect(worldSnapOf({ x: 0, y: 0 }, ODD, 1)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("keeps an even container over a 2x display (the centre is already whole)", () => {
    expect(worldSnapOf({ x: 0, y: 0 }, EVEN, 2)).toEqual({ x: 0, y: 0 });
  });

  it("snaps a fractional device ratio's centre (the sub-pixel shift)", () => {
    // 566 / 2 = 283 CSS px -> 353.75 device px at 1.25: the snap stands the
    // origin at 354 device px (283.2 CSS px). The width (404 -> 505) stands
    // whole already.
    const snap = worldSnapOf({ x: 0, y: 0 }, EVEN, 1.25);
    expect(snap.y).toBeCloseTo(0.2, 6);
    expect(snap.x).toBe(0);
  });

  it("snaps the fractional pan a wheel zoom leaves", () => {
    // The two-decimal pan (203.99) over an even container: the origin stands
    // at 486.99 -> 487.
    expect(worldSnapOf({ x: 0, y: 203.99 }, EVEN, 1).y).toBeCloseTo(0.01, 6);
  });

  it("stands no shift over an unmeasured container (the first frame / the jsdom)", () => {
    expect(worldSnapOf({ x: 12, y: 20 }, { width: 0, height: 0 }, 1)).toEqual({ x: 0, y: 0 });
  });
});
