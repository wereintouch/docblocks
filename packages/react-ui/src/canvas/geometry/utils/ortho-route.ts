/**
 * The orthogonal connector's route: the port stubs (the anchored endpoint
 * leaves / enters along its outward normal; the free point stands the
 * zero-length stub — its own point), the reader's stored bends (the custom
 * route — the automatic avoidance off), the automatic avoidance's candidate
 * selection (the shortest clear route over the single-bend pool + the
 * two-bend-line U's — the length stands first, then the bend count, then
 * the pool's deterministic order; the obstacle-free scene stands the default
 * elbow — the single candidate's stand, no selection), and the live segment
 * drag's parallel move. The returned vertices are the route's CANONICAL
 * stand (the explicit stub's vertices included — the segment editing's
 * pick / move / commit space); the drawn `d` deduplicates them (the zero
 * runs collapse, the look and the label's seat stand preserved).
 */
import { customRouteOf, moveSegmentRoute } from "../../connector-segment";
import { snapGrid } from "../../grid";
import { ORTHO_AVOID_MARGIN_PX, ORTHO_DETOUR_PX, ORTHO_STUB_PX, SINGLE_BEND_EDGE_CAP, U_EDGE_CAP } from "../constants";
import type { EndpointPoint, RoutePoint } from "../models";
import type { ConnectorPathOptions } from "./connector-options";
import { OBSTACLE_GRID_MIN, buildObstacleGrid, routeHitsGrid, topKSpanEdges } from "./obstacles";
import { hasEndSpike, routeBends, routeHitsObstacles, routeKeyLess, routeKeyOf, routeLength } from "./route";

/** The ortho route's vertices (the stub points + the bends). */
function orthoRouteOf(a: EndpointPoint, b: EndpointPoint, options: ConnectorPathOptions): RoutePoint[] {
  const { obstacles, custom, segment } = options;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [a, b];
  // The port's STUB: the anchored endpoint (the non-zero normal) leaves
  // / is entered along its OUTWARD normal for the fixed offset — the
  // approach stands outside the block (the side run is parallel to the
  // edge at the 20-px offset and turns into the port at a right
  // angle); the free point (the zero normal) stands the zero-length stub
  // (its own point — the explicit vertex the segment's index space needs).
  const aAnchored = a.nx !== 0 || a.ny !== 0;
  const bAnchored = b.nx !== 0 || b.ny !== 0;
  const aOut = aAnchored ? { x: a.x + a.nx * ORTHO_STUB_PX, y: a.y + a.ny * ORTHO_STUB_PX } : a;
  const bIn = bAnchored ? { x: b.x + b.nx * ORTHO_STUB_PX, y: b.y + b.ny * ORTHO_STUB_PX } : b;
  // The reader's own route: the stored bends hold the middle (the automatic
  // avoidance stands off — the drawn route is what was set); the live segment
  // drag stands over the canonical stand (the collinear neighbour's jog's
  // insert keeps the route orthogonal).
  if (custom !== undefined && custom.length > 0) {
    const base = customRouteOf(a, b, aOut, bIn, custom);
    return segment !== undefined && segment !== null ? moveSegmentRoute(base, segment.index, segment.delta) : base;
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
    return ts_.map(snapGrid);
  };
  const tsList = [
    horizontal ? tsOf(aOut.x, bIn.x, true) : tsOf(aOut.y, bIn.y, false),
    horizontal ? tsOf(aOut.y, bIn.y, false) : tsOf(aOut.x, bIn.x, true),
  ];
  // The route = the stubs + the bend's two points (the stubs stand at
  // the stub-less points when the endpoint stands no normal — the
  // zero-length stub's explicit vertex).
  const routeOf = (bend: RoutePoint[]): RoutePoint[] => {
    const points: RoutePoint[] = [a, aOut];
    points.push(...bend);
    points.push(bIn, b);
    return points;
  };
  // The selection pool: the single-bend's CLEAR candidates stand first
  // (the list order — the default elbow first), the U's append (the
  // sealed corridor's only clear set).
  const pool: { points: RoutePoint[]; length: number; bends: number; key: number[] }[] = [];
  for (let i = 0; i < structures.length; i++) {
    const structure = structures[i];
    const ts = tsList[i];
    if (structure === undefined || ts === undefined) continue;
    for (const t of ts) {
      const candidate = routeOf(structure(t));
      // The END SPIKE's candidate (the approach runs into the port and
      // right back) stands off the pool: the drawn route's collapse drops
      // the port's approach run (the arrowhead reads off the normal).
      if (hasEndSpike(candidate)) continue;
      if (avoid && hits(candidate)) continue;
      // The obstacle-free scene: the lengths stand equal (0) and the
      // pool's first entry (the default elbow) stands the pick.
      pool.push({
        points: candidate,
        // The FIXED PRECISION (the 2-decimal's rounding): the mathematically
        // equal-length's routes (the slide's telescope) stand no fp-noise
        // split — the tie resolves over the bends / the key.
        length: Math.round(routeLength(candidate) * 100) / 100,
        bends: routeBends(candidate),
        key: routeKeyOf(candidate),
      });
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
    for (const y1 of ys.map(snapGrid)) {
      for (const x1 of xs.map(snapGrid)) {
        // F1: aOut -> (x1, aOut.y) -> (x1, y1) -> (bIn.x, y1) -> bIn
        // (the exit horizontal first).
        const f1 = routeOf([
          { x: x1, y: aOut.y },
          { x: x1, y: y1 },
          { x: bIn.x, y: y1 },
        ]);
        if (!hits(f1) && !hasEndSpike(f1))
          pool.push({
            points: f1,
            length: Math.round(routeLength(f1) * 100) / 100,
            bends: routeBends(f1),
            key: routeKeyOf(f1),
          });
        // F2: aOut -> (aOut.x, y1) -> (x1, y1) -> (x1, bIn.y) -> bIn
        // (the exit vertical first).
        const f2 = routeOf([
          { x: aOut.x, y: y1 },
          { x: x1, y: y1 },
          { x: x1, y: bIn.y },
        ]);
        if (!hits(f2) && !hasEndSpike(f2))
          pool.push({
            points: f2,
            length: Math.round(routeLength(f2) * 100) / 100,
            bends: routeBends(f2),
            key: routeKeyOf(f2),
          });
      }
    }
  }
  let points: RoutePoint[] | null = null;
  if (pool.length > 0) {
    // The selection (the strict TOTAL ORDER — the unique winner): the
    // LENGTH first (the shortest clear route — the near detour's stand over
    // the far's, the resting route's flip stands only over the true
    // length's crossing), then the BENDS (the straighter over the equal
    // length), then the route's OWN canonical geometric key (the
    // deduplicated vertex sequence's lexicographic comparison — the pool's
    // index and the generation's order stand off: the equal-fitness's
    // routes always resolve to the same winner, stable over the small's
    // shifts until the geometry crosses a threshold).
    let best = 0;
    for (let i = 1; i < pool.length; i += 1) {
      const candidate = pool[i]!;
      const current = pool[best]!;
      if (
        candidate.length < current.length ||
        (candidate.length === current.length &&
          (candidate.bends < current.bends ||
            (candidate.bends === current.bends && routeKeyLess(candidate.key, current.key))))
      ) {
        best = i;
      }
    }
    points = pool[best]!.points;
  }
  // The fallback (no clear candidate): the default elbow stands on its
  // OWN axis (the crossing stands when no route is clear).
  const midCoord = snapGrid(horizontal ? (aOut.x + bIn.x) / 2 : (aOut.y + bIn.y) / 2);
  const final = points ?? routeOf(structures[0]!(midCoord));
  // The live segment drag (the gesture's first move materializes the auto
  // route): the canonical stand's own index space (the stub's / the
  // collinear neighbour's jog's insert keeps the route orthogonal).
  return segment !== undefined && segment !== null ? moveSegmentRoute(final, segment.index, segment.delta) : final;
}

export { orthoRouteOf };
