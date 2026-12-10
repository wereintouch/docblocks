/**
 * The fixed-sectors' route solver (the sector's model): the route is the
 * chain of the straight atomic runs (the sectors). A fixed sector locks
 * its CARRIER line (the axis + the offset) in the world's space; the
 * extent (the run's length between the boundary's corners) stands the
 * neighbors' auto routing — the boundary's corners slide over the line
 * (the lengthen / the shorten to 0 / the past — the extent ≤ 0 stands the
 * dead sector: the route stands stitched without it, the data's prune
 * stands on the next commit). The fixed's runs stand drawn over the
 * obstacles (the user's intent's absolute stand); the auto's links avoid
 * the obstacles (the links' machinery stands in ./sector-links).
 *
 * The chain's order stands the strict TOTAL selection over the
 * permutation's pool (the ≤ 3's lines' count — the factorial's cap): the
 * dead's count first (the user's fixed's lines stand preserved over the
 * length's shorten), then the length's, the bends', the route's OWN
 * canonical's key (the unique winner's stand — the deterministic's
 * rerun's parity over the stored's data's order's irrelevance).
 */
import { snapGrid } from "../../grid";
import type { Box, EndpointPoint, RoutePoint } from "../models";
import { orthoStubOf } from "./connector";
import { orthoRouteOf } from "./ortho-route";
import { routeBends, routeKeyLess, routeKeyOf, routeLength } from "./route";
import {
  type SectorLine,
  absoluteLines,
  crossParam,
  dedupPoints,
  dropCandidates,
  extentOf,
  linkClear,
  linkToLine,
  linkToPoint,
  nextJunctionCoord,
  pt,
} from "./sector-links";

/** The solver's output: the canonical's vertices (the stubs' + the
 * corners' — the pick / move / commit's space) + the dead's sectors'
 * indexes (the extent ≤ 0 — the caller's prune's stand). */
interface SectorRouteResult {
  points: RoutePoint[];
  dead: number[];
}

/**
 * The PARALLEL's link (the middle's stand): the run over `s` to the
 * drop's start (the canonical's column = the next's junction's
 * coordinate), the drop to the `next`'s line (the detour's candidates),
 * the landing over `next`. The output: the vertices (the cursor stands
 * excluded) + the landing's point + the line's run's end (the extent's
 * stand).
 */
function linkParallel(
  cursor: RoutePoint,
  s: SectorLine,
  next: SectorLine,
  junction: number,
  abs: readonly { axis: "h" | "v"; coord: number }[],
  obstacles: readonly Box[]
): { verts: RoutePoint[]; land: RoutePoint; onLine: RoutePoint } {
  if (s.offset === next.offset) {
    return { verts: [], land: pt(cursor), onLine: pt(cursor) };
  }
  const candidates = dropCandidates(junction, obstacles);
  for (const c of candidates) {
    const onLine: RoutePoint = s.axis === "h" ? { x: c, y: s.offset } : { x: s.offset, y: c };
    const land: RoutePoint = s.axis === "h" ? { x: c, y: next.offset } : { x: next.offset, y: c };
    const verts = dedupPoints([onLine, land]);
    if (linkClear(cursor, verts, land, abs, obstacles)) {
      return { verts, land: pt(land), onLine: pt(onLine) };
    }
  }
  const onLine = s.axis === "h" ? { x: junction, y: s.offset } : { x: s.offset, y: junction };
  const land = s.axis === "h" ? { x: junction, y: next.offset } : { x: next.offset, y: junction };
  return { verts: dedupPoints([pt(onLine), pt(land)]), land: pt(land), onLine: pt(onLine) };
}

/**
 * The route's build over the live's sectors: the stub's start, the
 * sectors' chain (the entry's links, the runs, the middle's links), the
 * exit's link, the stub's end. The dead's sectors' extent's are
 * collected (the caller's fixed-point's prune's stand).
 */
function buildRoute(
  a: EndpointPoint,
  b: EndpointPoint,
  live: readonly number[],
  sectors: readonly SectorLine[],
  obstacles: readonly Box[]
): SectorRouteResult {
  if (live.length === 0) {
    return { points: orthoRouteOf(a, b, { obstacles }), dead: [] };
  }
  const aOut = orthoStubOf(a);
  const bIn = orthoStubOf(b);
  const abs = absoluteLines(live, sectors, a, aOut, b, bIn);
  const dead: number[] = [];
  const pts: RoutePoint[] = [pt(a), pt(aOut)];
  let cursor = pt(aOut);
  for (let pos = 0; pos < live.length; pos += 1) {
    const s = sectors[live[pos]!]!;
    const isLast = pos === live.length - 1;
    const entry = linkToLine(cursor, s, abs, obstacles);
    pts.push(...entry.verts);
    const E = entry.land;
    cursor = pt(E);
    let X: RoutePoint;
    if (isLast) {
      const exit = linkToPoint(cursor, bIn, s, abs, obstacles);
      pts.push(...exit.verts);
      X = exit.onLine;
    } else {
      const next = sectors[live[pos + 1]!]!;
      if (next.axis !== s.axis) {
        // The perpendicular's adjacency: the corner over the intersection
        // (the fixed's stand — the link stands none).
        const Xp: RoutePoint = s.axis === "h" ? { x: next.offset, y: s.offset } : { x: s.offset, y: next.offset };
        if (Xp.x !== cursor.x || Xp.y !== cursor.y) pts.push(Xp);
        cursor = Xp;
        X = Xp;
      } else {
        const junction = nextJunctionCoord(s, live, pos + 1, sectors, bIn);
        const link = linkParallel(cursor, s, next, junction, abs, obstacles);
        pts.push(...link.verts);
        cursor = pt(link.land);
        X = link.onLine;
      }
    }
    if (extentOf(s, E, X) <= 0) dead.push(live[pos]!);
  }
  pts.push(pt(bIn), pt(b));
  return { points: dedupPoints(pts), dead };
}

/**
 * The route's CHAIN's order over the live's sectors: the full permutation's
 * pool over the small's count (the ≤ 3's lines — the user's fix's count),
 * the crossing's parameter's single chain over the rest (the factorial's
 * cost's cap). The stored's data's order stands the selection's input only
 * (the stale's order's stand — the selection's winner's route stands the
 * data's order's irrelevance, the commit's path's order's convergence).
 */
function chainOrders(
  live: readonly number[],
  sectors: readonly SectorLine[],
  aOut: RoutePoint,
  bIn: RoutePoint
): number[][] {
  if (live.length <= 1) return [[...live]];
  if (live.length > 3) {
    const sorted = [...live].sort((u, v) => crossParam(sectors[u]!, aOut, bIn) - crossParam(sectors[v]!, aOut, bIn));
    return [sorted];
  }
  const orders: number[][] = [];
  const permute = (rest: number[], acc: number[]): void => {
    if (rest.length === 0) {
      orders.push(acc);
      return;
    }
    for (let i = 0; i < rest.length; i += 1) {
      const head = rest[i]!;
      permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, head]);
    }
  };
  permute([...live], []);
  return orders;
}

/** The single order's fixed-point's resolve (the dead's sectors' prune's
 * re-solve, up to the sectors' count — the dead's accumulate over the
 * iterations: a sector pruned by the middle's re-solve stands reported
 * too). */
function resolveOrder(
  a: EndpointPoint,
  b: EndpointPoint,
  live: readonly number[],
  sectors: readonly SectorLine[],
  obstacles: readonly Box[]
): SectorRouteResult {
  let currentLive = [...live];
  const deadAll = new Set<number>();
  let result = buildRoute(a, b, currentLive, sectors, obstacles);
  let iter = 0;
  while (result.dead.length > 0 && iter < sectors.length + 1) {
    iter += 1;
    for (const d of result.dead) deadAll.add(d);
    const deadSet = new Set(result.dead);
    const nextLive = currentLive.filter((i) => !deadSet.has(i));
    if (nextLive.length === currentLive.length) break;
    currentLive = nextLive;
    result = buildRoute(a, b, currentLive, sectors, obstacles);
  }
  return { points: result.points, dead: [...deadAll].sort((u, v) => u - v) };
}

/**
 * The fixed-sectors' route (the public's entry): the chain's order's
 * selection over the permutation's pool (the small's count's stand) — the
 * strict TOTAL order (the dead's count first: the user's fixed's lines
 * stand preserved over the length's shorten, then the length's, the
 * bends', the route's OWN canonical key — the unique winner's stand, the
 * deterministic's rerun's parity). The winner's dead's list stands the
 * data's prune's stand over the commit.
 */
function sectorRouteOf(
  a: EndpointPoint,
  b: EndpointPoint,
  sectors: readonly SectorLine[],
  obstacles: readonly Box[]
): SectorRouteResult {
  if (a.x === b.x && a.y === b.y) return { points: [pt(a), pt(b)], dead: sectors.map((_, i) => i) };
  const aOut = orthoStubOf(a);
  const bIn = orthoStubOf(b);
  const all = sectors.map((_, i) => i);
  let best: { route: SectorRouteResult; deadCount: number; length: number; bends: number; key: number[] } | null = null;
  for (const order of chainOrders(all, sectors, aOut, bIn)) {
    const route = resolveOrder(a, b, order, sectors, obstacles);
    const deadCount = route.dead.length;
    const length = routeLength(route.points);
    const bends = routeBends(route.points);
    const key = routeKeyOf(route.points);
    if (
      best === null ||
      deadCount < best.deadCount ||
      (deadCount === best.deadCount &&
        (length < best.length ||
          (length === best.length && (bends < best.bends || (bends === best.bends && routeKeyLess(key, best.key))))))
    ) {
      best = { route, deadCount, length, bends, key };
    }
  }
  return best !== null ? best.route : { points: [pt(a), pt(b)], dead: all };
}

/** The run's sector (both vertices on the carrier line, over the eps) —
 * the fixed sector's index, or `null` over the auto run (the drag's new
 * sector's stand). */
function sectorIndexOfRun(
  sectors: readonly SectorLine[],
  route: readonly RoutePoint[],
  runIndex: number
): number | null {
  const p = route[runIndex];
  const q = route[runIndex + 1];
  if (p === undefined || q === undefined || (p.x === q.x && p.y === q.y)) return null;
  for (let i = 0; i < sectors.length; i += 1) {
    const s = sectors[i]!;
    const on =
      s.axis === "h"
        ? Math.abs(p.y - s.offset) <= 0.01 && Math.abs(q.y - s.offset) <= 0.01
        : Math.abs(p.x - s.offset) <= 0.01 && Math.abs(q.x - s.offset) <= 0.01;
    if (on) return i;
  }
  return null;
}

/**
 * The parallel drag's candidate sectors (the live preview's inputs): the
 * stored sectors, the dragged run's sector's carrier line shifted by the
 * delta (the run's axis's perpendicular: the horizontal's over y, the
 * vertical's over x). The dragged run's AUTO stand (no stored sector over
 * its line) stands the NEW sector's stand — the run's own line over the
 * drag's moment (the fix's moment's from / to), the commit's conversion's
 * stand.
 */
function draggedSectorsOf(
  sectors: readonly SectorLine[],
  route: readonly RoutePoint[],
  runIndex: number,
  delta: number
): SectorLine[] {
  const own = sectorIndexOfRun(sectors, route, runIndex);
  const live = own === null ? [...sectors] : sectors.map((s, i) => (i === own ? { ...s } : s));
  if (own === null) {
    const p = route[runIndex]!;
    const q = route[runIndex + 1]!;
    const axis = p.y === q.y ? "h" : "v";
    const offset = snapGrid((axis === "h" ? p.y : p.x) + delta);
    live.push({ axis, offset, from: { x: p.x, y: p.y }, to: { x: q.x, y: q.y } });
    return live;
  }
  const s = live[own]!;
  s.offset = snapGrid(s.offset + delta);
  return live;
}

export { sectorRouteOf, sectorIndexOfRun, draggedSectorsOf };
export type { SectorLine, SectorRouteResult };
