import { describe, expect, it } from "vitest";

import { orthoRouteOf } from "../src/canvas/geometry/utils/ortho-route";
import { sectorRouteOf } from "../src/canvas/geometry/utils/sector-route";

const onGrid = (points: readonly { x: number; y: number }[]) =>
  points.every(({ x, y }) => x % 10 === 0 && y % 10 === 0);

describe("orthogonal grid routing", () => {
  it("snaps midpoint candidates for aligned endpoints", () => {
    const points = orthoRouteOf({ x: 0, y: 0, nx: 0, ny: 0 }, { x: 90, y: 40, nx: 0, ny: 0 }, {});
    expect(onGrid(points)).toBe(true);
  });

  it("snaps obstacle detours for auto and sector routes", () => {
    const a = { x: 0, y: 0, nx: 1, ny: 0 };
    const b = { x: 200, y: 100, nx: -1, ny: 0 };
    const obstacles = [{ x: 100.3, y: 40.2, w: 70.7, h: 90.3 }];
    const sector = { axis: "h" as const, offset: 60, from: { x: 20, y: 60 }, to: { x: 180, y: 60 } };
    expect(onGrid(orthoRouteOf(a, b, { obstacles }))).toBe(true);
    expect(onGrid(sectorRouteOf(a, b, [sector], obstacles).points)).toBe(true);
  });
});
