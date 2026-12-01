import { describe, expect, it } from "vitest";

import type { Box } from "../src/canvas/geometry/models";
import { orthoRouteOf } from "../src/canvas/geometry/utils/ortho-route";
import { sectorRouteOf } from "../src/canvas/geometry/utils/sector-route";
import type { SectorLine } from "../src/canvas/geometry/utils/sector-route";

const east = (x: number, y: number) => ({ x, y, nx: 1, ny: 0 });
const west = (x: number, y: number) => ({ x, y, nx: -1, ny: 0 });
const north = (x: number, y: number) => ({ x, y, nx: 0, ny: -1 });

const flat = (points: { x: number; y: number }[]): string => points.map((p) => `${p.x} ${p.y}`).join(" | ");

describe("sectorRouteOf (the fixed-sectors' model)", () => {
  it("stands the auto route over the empty sectors (the parity)", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    const auto = orthoRouteOf(a, b, {});
    const sector = sectorRouteOf(a, b, [], []);
    expect(flat(sector.points)).toBe(flat(auto));
    expect(sector.dead).toEqual([]);
  });

  it("stands the single h sector's route over the run + the drops", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    const sector: SectorLine = { axis: "h", offset: 40, from: { x: -10, y: 40 }, to: { x: 10, y: 40 } };
    const result = sectorRouteOf(a, b, [sector], []);
    // a -> stub -> the drop over the start's column -> the run over y=40 ->
    // the drop over the end's column -> the stub -> b.
    expect(flat(result.points)).toBe("-250 0 | -232 0 | -232 40 | 232 40 | 232 0 | 250 0");
    expect(result.dead).toEqual([]);
  });

  it("stands the perpendicular pair's corner over the intersection (the fixed angle)", () => {
    const a = east(-250, 0);
    const b = north(250, 218);
    const sectors: SectorLine[] = [
      { axis: "h", offset: 40, from: { x: -10, y: 40 }, to: { x: 10, y: 40 } },
      { axis: "v", offset: 100, from: { x: 100, y: 10 }, to: { x: 100, y: 50 } },
    ];
    const result = sectorRouteOf(a, b, sectors, []);
    // The chain's order's selection (the length's tie's stand over the
    // bends': the [v, h]'s route stands the 3-bend's stand over the [h, v]'s
    // 4-bend's): the slide over the port's row to the v's line, the v's run
    // up to the h's, the h's run over the fixed's (the corner over the
    // intersection's stand), the exit's drop over the end's stub's column.
    expect(flat(result.points)).toBe("-250 0 | -232 0 | 100 0 | 100 40 | 250 40 | 250 200 | 250 218");
    expect(result.dead).toEqual([]);
  });

  it("stands the reversed-orientation sector ALIVE (the extent's unsigned stand)", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    // The from -> to runs RIGHT-TO-LEFT, the route's run left-to-right:
    // the carrier's line is undirected (the fix locks the line, not the
    // direction) — the extent stands the unsigned length (the alive's
    // stand), the route's run passes the line in the stored extent's
    // reverse.
    const sector: SectorLine = { axis: "h", offset: 40, from: { x: 10, y: 40 }, to: { x: -10, y: 40 } };
    const result = sectorRouteOf(a, b, [sector], []);
    expect(result.dead).toEqual([]);
    // The route stands the line's route (the direction's stand no parity
    // over the stored extent's orientation).
    expect(flat(result.points)).toBe("-250 0 | -232 0 | -232 40 | 232 40 | 232 0 | 250 0");
  });

  it("stands the fixed run over the obstacle (the absolute's stand) + the drop's detour", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    const sector: SectorLine = { axis: "h", offset: 40, from: { x: -10, y: 40 }, to: { x: 10, y: 40 } };
    // The box over the start's drop column (the detour's stand over the
    // entry's drop; the fixed's run stands the crossing).
    const obstacles: Box[] = [{ x: -232, y: 20, w: 40, h: 80 }];
    const result = sectorRouteOf(a, b, [sector], obstacles);
    // The entry's drop detours to the nearest clear column (-256 — the
    // detour's px over the span), the run stands drawn over the box.
    expect(flat(result.points)).toBe("-250 0 | -232 0 | -256 0 | -256 40 | 232 40 | 232 0 | 250 0");
    expect(result.dead).toEqual([]);
  });

  it("stands the dead sectors' fixed point (the corners' merge's prune)", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    // The v sector's line over x = -232 (the start's stub's column): the
    // entry's landing stands the aOut itself (the cursor over the line),
    // the h line's corner stands the same point (the intersection over
    // x = -232, y = 0) — the v run's zero's length -> the merge's dead.
    const sectors: SectorLine[] = [
      { axis: "h", offset: 0, from: { x: -10, y: 0 }, to: { x: 10, y: 0 } },
      { axis: "v", offset: -232, from: { x: -232, y: 10 }, to: { x: -232, y: 50 } },
    ];
    const result = sectorRouteOf(a, b, sectors, []);
    // The v sector's splice (the stored's index 1), the h line's route's
    // stand (the port's row's run — the zero's run's collapse's stand).
    expect(result.dead).toEqual([1]);
    expect(flat(result.points)).toBe("-250 0 | -232 0 | 232 0 | 250 0");
  });

  it("stands the perpendicular pair's route over the both lines' (the seeded's scene)", () => {
    // The seeded's scene's stand: the h line's far over the figures (the
    // fixed's), the v line's between, the blocker's box over the v run
    // (the fixed's run stands drawn over it — the absolute's stand). The
    // stored's order [v, h] stands the traversal's parity (the crossing's
    // parameter's sort — the stored's order's irrelevance).
    const a = east(-300, 0);
    const b = west(100, -40);
    const obstacles: Box[] = [{ x: -100, y: -40, w: 40, h: 40 }];
    const hLine: SectorLine = { axis: "h", offset: -100, from: { x: -280, y: -100 }, to: { x: 80, y: -100 } };
    const vLine: SectorLine = { axis: "v", offset: -100, from: { x: -100, y: 20 }, to: { x: -100, y: -40 } };
    const result = sectorRouteOf(a, b, [vLine, hLine], obstacles);
    expect(result.dead).toEqual([]);
    // The chain's order's selection (the strict total order's stand): the
    // both orders' tie (the length's, the bends') stands the key's — the
    // [h, v]'s route (the drop over the port's column, the h's run over
    // the fixed's — the v run stands over the blocker: the absolute's
    // stand, the exit's drop over the target's column — the axis-aligned's
    // tail's stand, no diagonal's).
    expect(flat(result.points)).toBe("-300 0 | -282 0 | -282 -100 | -100 -100 | -100 -40 | 82 -40 | 100 -40");
    // The stored's order's parity: the [h, v] stand stands the same route
    // (the deterministic's stand over the data's order's stand).
    const reversed = sectorRouteOf(a, b, [hLine, vLine], obstacles);
    expect(flat(reversed.points)).toBe(flat(result.points));
    expect(reversed.dead).toEqual(result.dead);
  });
});

describe("orthoRouteOf's selection (the total order's stand)", () => {
  it("stands the obstacle-free elbow stable (the key's tie-break)", () => {
    const a = east(-200, -100);
    const b = west(200, 100);
    const points = orthoRouteOf(a, b, {});
    // The selection's winner (the length's -> the bends' -> the key's
    // stand) — the deterministic's pin (the rerun's parity).
    const once = flat(points);
    for (let i = 0; i < 5; i += 1) {
      expect(flat(orthoRouteOf(a, b, {}))).toBe(once);
    }
  });

  it("stands the near detour over the far's (the length's first)", () => {
    const a = east(-250, 0);
    const b = west(250, 0);
    // The box seals the default's straight line (the detour's stand).
    const obstacles: Box[] = [{ x: 0, y: 0, w: 40, h: 200 }];
    const points = orthoRouteOf(a, b, { obstacles });
    // The route detours under the box (the y1 = the box's edge + the
    // margin's stand) over the near clear column (x1 = 32), and never
    // crosses the box's own span.
    expect(flat(points)).toBe("-250 0 | -232 0 | -232 -112 | 32 -112 | 32 0 | 232 0 | 250 0");
    // The deterministic's pin (the rerun's parity over the total order).
    const once = flat(points);
    for (let i = 0; i < 5; i += 1) {
      expect(flat(orthoRouteOf(a, b, { obstacles }))).toBe(once);
    }
  });
});

export {};
