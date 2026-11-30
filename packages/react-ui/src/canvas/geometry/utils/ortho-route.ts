/**
 * The orthogonal connector's route: the port stubs (the anchored endpoint
 * leaves / enters along its outward normal), the reader's stored bends (the
 * custom route — the automatic avoidance off), the automatic avoidance's
 * candidate selection (the shortest clear route over the single-bend pool +
 * the two-bend-line U's; the obstacle-free scene stands the default elbow
 * byte-for-byte), and the live segment drag's parallel move. The returned
 * vertices are the drawn polyline (the route's own order).
 */
import { customRouteOf, moveSegmentRoute, simplifyRoute } from "../../connector-segment";
import { ORTHO_AVOID_MARGIN_PX, ORTHO_DETOUR_PX, ORTHO_STUB_PX, SINGLE_BEND_EDGE_CAP, U_EDGE_CAP } from "../constants";
import type { EndpointPoint, RoutePoint } from "../models";
import type { ConnectorPathOptions } from "./connector-options";
import { OBSTACLE_GRID_MIN, buildObstacleGrid, routeHitsGrid, topKSpanEdges } from "./obstacles";
import { routeBends, routeHitsObstacles, routeLength } from "./route";

/** The ortho route's vertices (the stub points + the bends). */
function orthoRouteOf(a: EndpointPoint, b: EndpointPoint, options: ConnectorPathOptions): RoutePoint[] {
  const { obstacles, custom, segment, noStub = false } = options;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [a, b];
  // The port's STUB: the anchored endpoint (the non-zero normal) leaves
  // / is entered along its OUTWARD normal for the fixed offset — the
  // approach stands outside the block (the side run is parallel to the
  // edge at the 12-px offset and turns into the port at a right
  // angle); the free point (the zero normal) stands no stub (the elbow
  // reaches it directly).
  const aAnchored = !noStub && (a.nx !== 0 || a.ny !== 0);
  const bAnchored = !noStub && (b.nx !== 0 || b.ny !== 0);
  const aOut = aAnchored ? { x: a.x + a.nx * ORTHO_STUB_PX, y: a.y + a.ny * ORTHO_STUB_PX } : a;
  const bIn = bAnchored ? { x: b.x + b.nx * ORTHO_STUB_PX, y: b.y + b.ny * ORTHO_STUB_PX } : b;
  const stubEnds = { first: aAnchored, last: bAnchored };
  // The adaptered route: the stored bends hold the middle (the reader's
  // own route — the automatic avoidance stands off: the drawn route is
  // what was set). The live segment drag stands over it (or over the
  // auto route when no bends stand yet — the gesture's first move).
  const customRoute = (bends: readonly [number, number][]): RoutePoint[] =>
    customRouteOf(a, b, aOut, bIn, bends, stubEnds);
  // The reader's own route: the stored bends hold the middle (the automatic
  // avoidance stands off — the drawn route is what was set); the live segment
  // drag stands over it.
  if (custom !== undefined && custom.length > 0) {
    const route = customRoute(custom);
    const moved =
      segment !== undefined && segment !== null
        ? moveSegmentRoute(route, segment.index, segment.delta, stubEnds)
        : route;
    return simplifyRoute(moved);
  }
  // The bend-line candidates (the deterministic order — the default
  // elbow stands first, so an obstacle-free scene stands
  // byte-for-byte): the
  // dominant axis' midpoint, the other axis' midpoint, the L-shapes
  // (the bend on an endpoint's own line), and the outer detours (the
  // span offset by the detour px, both sides).
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const structures: Array<(t: number) => RoutePoint[]> = [
    horizontal
      ? (t) => [
          { x: t, y: aOut.y },
          { x: t, y: bIn.y },
        ]
      : (t) => [
          { x: aOut.x, y: t },
          { x: bIn.x, y: t },
        ],
    horizontal
      ? (t) => [
          { x: aOut.x, y: t },
          { x: bIn.x, y: t },
        ]
      : (t) => [
          { x: t, y: aOut.y },
          { x: t, y: bIn.y },
        ],
  ];
  const avoid = obstacles !== undefined && obstacles.length > 0;
  const obs = obstacles ?? [];
  // The route's hit test: the dense set's spatial grid (the segment's
  // local stand — the per-candidate cost is the cells' density, not the
  // set's size), the small set's direct scan.
  const grid = avoid && obs.length >= OBSTACLE_GRID_MIN ? buildObstacleGrid(obs) : null;
  const hits = (points: readonly RoutePoint[]): boolean =>
    grid !== null ? routeHitsGrid(points, grid) : routeHitsObstacles(points, obs);
  // The pool's obstacle edges per axis (the input order — the small scene's
  // pool stands the former's candidate order byte-for-byte): each box's
  // both edges inset by the margin (the detour's clearance).
  const xEdges: number[] = [];
  const yEdges: number[] = [];
  if (avoid) {
    for (const r of obs) {
      xEdges.push(r.x - r.w / 2 - ORTHO_AVOID_MARGIN_PX, r.x + r.w / 2 + ORTHO_AVOID_MARGIN_PX);
      yEdges.push(r.y - r.h / 2 - ORTHO_AVOID_MARGIN_PX, r.y + r.h / 2 + ORTHO_AVOID_MARGIN_PX);
    }
  }
  // The per-structure candidate order (the structure's OWN axis
  // coords): the midpoint (the default elbow), the L-shapes (the bend
  // on an endpoint's own line), the outer detours (the span offset,
  // both sides), and the OBSTACLE detours (the NEAREST obstacle's edges
  // on the structure's axis — the bounded cap keeps the pool's size off
  // the sibling count; a far edge's detour is longer than the near
  // one's, so the cap drops only the candidates the selection cannot
  // pick).
  const tsOf = (c1: number, c2: number, structureHorizontal: boolean): number[] => {
    const ts_ = [(c1 + c2) / 2, c2, c1, Math.min(c1, c2) - ORTHO_DETOUR_PX, Math.max(c1, c2) + ORTHO_DETOUR_PX];
    if (avoid) {
      ts_.push(...topKSpanEdges(structureHorizontal ? xEdges : yEdges, c1, c2, SINGLE_BEND_EDGE_CAP));
    }
    return ts_;
  };
  const tsList = [
    horizontal ? tsOf(aOut.x, bIn.x, true) : tsOf(aOut.y, bIn.y, false),
    horizontal ? tsOf(aOut.y, bIn.y, false) : tsOf(aOut.x, bIn.x, true),
  ];
  // The route = the stubs + the bend's two points (the stubs stand at
  // the stub-less points when the endpoint stands no normal).
  const routeOf = (bend: RoutePoint[]): RoutePoint[] => {
    const points: RoutePoint[] = [a];
    if (aAnchored) points.push(aOut);
    points.push(...bend);
    if (bAnchored) points.push(bIn);
    points.push(b);
    return points;
  };
  // The selection pool: the single-bend's CLEAR candidates stand first
  // (the list order — the default elbow first), the U's append (the
  // sealed corridor's only clear set). The shortest stands; the equal
  // length prefers the FEWER bends (the straighter route); the pool's
  // order breaks the remaining ties (deterministic).
  const pool: { points: RoutePoint[]; length: number; bends: number }[] = [];
  for (let i = 0; i < structures.length; i++) {
    const structure = structures[i];
    const ts = tsList[i];
    if (structure === undefined || ts === undefined) continue;
    for (const t of ts) {
      const candidate = routeOf(structure(t));
      if (avoid && hits(candidate)) continue;
      // The obstacle-free scene: the lengths stand equal (0) and the
      // pool's first entry (the default elbow) stands the pick.
      pool.push({ points: candidate, length: avoid ? routeLength(candidate) : 0, bends: routeBends(candidate) });
    }
  }
  if (avoid) {
    // The two-bend-line (U) candidates: both orientations (the exit
    // vertical / horizontal first), the corner's coords stand the span +
    // the NEAREST obstacle's detours (the bounded cap — the Cartesian
    // product over every edge stood the O(n^3) stand over the dense
    // surfaces).
    const xs = [
      Math.min(aOut.x, bIn.x) - ORTHO_DETOUR_PX,
      Math.max(aOut.x, bIn.x) + ORTHO_DETOUR_PX,
      ...topKSpanEdges(xEdges, aOut.x, bIn.x, U_EDGE_CAP),
    ];
    const ys = [
      Math.min(aOut.y, bIn.y) - ORTHO_DETOUR_PX,
      Math.max(aOut.y, bIn.y) + ORTHO_DETOUR_PX,
      ...topKSpanEdges(yEdges, aOut.y, bIn.y, U_EDGE_CAP),
    ];
    for (const y1 of ys) {
      for (const x1 of xs) {
        // F1: aOut -> (x1, aOut.y) -> (x1, y1) -> (bIn.x, y1) -> bIn
        // (the exit horizontal first).
        const f1 = routeOf([
          { x: x1, y: aOut.y },
          { x: x1, y: y1 },
          { x: bIn.x, y: y1 },
        ]);
        if (!hits(f1)) pool.push({ points: f1, length: routeLength(f1), bends: routeBends(f1) });
        // F2: aOut -> (aOut.x, y1) -> (x1, y1) -> (x1, bIn.y) -> bIn
        // (the exit vertical first).
        const f2 = routeOf([
          { x: aOut.x, y: y1 },
          { x: x1, y: y1 },
          { x: x1, y: bIn.y },
        ]);
        if (!hits(f2)) pool.push({ points: f2, length: routeLength(f2), bends: routeBends(f2) });
      }
    }
  }
  let points: RoutePoint[] | null = null;
  if (pool.length > 0) {
    let best = 0;
    for (let i = 1; i < pool.length; i++) {
      const candidate = pool[i]!;
      const current = pool[best]!;
      // The (length, bends) order: the shorter route stands; the equal
      // length prefers the FEWER bends (the straighter route). The bend
      // tiebreaker stands only over the obstacle scene (the avoid flag) —
      // the obstacle-free scene's equal lengths (0) keep the list order
      // (the default elbow byte-for-byte). The list order breaks the
      // remaining ties (stability).
      const fewerBends = avoid && candidate.length === current.length && candidate.bends < current.bends;
      if (candidate.length < current.length || fewerBends) best = i;
    }
    points = pool[best]!.points;
  }
  // The fallback (no clear candidate): the default elbow stands on its
  // OWN axis (the crossing stands when no route is clear).
  const midCoord = horizontal ? (aOut.x + bIn.x) / 2 : (aOut.y + bIn.y) / 2;
  const final = points ?? routeOf(structures[0]!(midCoord));
  // The degenerate bends (the bend point at the stub's point) stand no
  // redundant L (the duplicate points collapse).
  const deduped = final.filter((p, i) => i === 0 || p.x !== final[i - 1]!.x || p.y !== final[i - 1]!.y);
  // The live segment drag (the gesture's first move materializes the auto
  // route): the auto route's own index space.
  return segment !== undefined && segment !== null
    ? simplifyRoute(moveSegmentRoute(deduped, segment.index, segment.delta, stubEnds))
    : deduped;
}

export { orthoRouteOf };
