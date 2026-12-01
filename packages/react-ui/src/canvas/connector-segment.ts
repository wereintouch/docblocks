/**
 * The orthogonal connector's SEGMENT editing (the drawio-parity stand): a
 * press on the line's straight run picks the segment (the stub's runs — the
 * port's attachment — stand the port-adjacent run's pick: the press at the
 * line's start / end drags the line as near the figure), a drag moves it
 * PARALLEL to itself in canvas-px steps, and the release merges the
 * collinear runs (two parallel pieces aligned into one line become one). A
 * route the reader adjusted stands CUSTOM: the stored points are the route's
 * bends (the world position's stand — the moved endpoint's anchor re-orths
 * the attachment runs at read time), so the automatic obstacle avoidance
 * stands off — the drawn route is the reader's.
 *
 * The route's vertices are the line's CANONICAL polyline: the port point,
 * the stub's outward point (an anchored endpoint stands one; the free / the
 * legacy stand the zero-length stub — the port's own point), the bends, the
 * end's stub point and the end point. The press, the live move and the
 * release's commit share the one canonical vertex space. The stub's runs
 * (the attachment) and a run over a COLLINEAR neighbour fix their shared
 * vertex: a JOG vertex lands beside it, so the line still leaves / enters
 * the port along its normal and the neighbour's line stays orthogonal (a
 * vertex moved out of a collinear run's line would tilt it). The DRAWN
 * stand deduplicates the canonical route (the zero runs collapse) — the
 * look and the label's seat stand preserved.
 */
import type { EndpointPoint, RoutePoint } from "./geometry";

/** The parallel move's step (canvas px): the dragged run lands on the grid. */
const SEGMENT_DRAG_STEP_PX = 10;

/** The run's movable axis: a vertical run moves in x, a horizontal one in y
 *  (null over a diagonal / a zero-length run — the route is orthogonal, so
 *  only a degenerate data stand bears one). */
function segmentAxisOf(from: RoutePoint, to: RoutePoint): "x" | "y" | null {
  if (from.x === to.x && from.y !== to.y) return "x";
  if (from.y === to.y && from.x !== to.x) return "y";
  return null;
}

/** Whether the two consecutive runs (p→q and q→r) stand on one line (the
 *  collinear middle): the shared vertex q's parallel move would tilt the
 *  second run out of its line. A zero-length first run stands no direction
 *  (the zero run bears no line to tilt). */
function collinearRuns(p: RoutePoint, q: RoutePoint, r: RoutePoint): boolean {
  const d1x = q.x - p.x;
  const d1y = q.y - p.y;
  if (d1x === 0 && d1y === 0) return false;
  return d1x * (r.y - q.y) - d1y * (r.x - q.x) === 0;
}

/** The stepped delta (the pointer's perpendicular movement over the step). */
function steppedSegmentDelta(raw: number): number {
  return Math.round(raw / SEGMENT_DRAG_STEP_PX) * SEGMENT_DRAG_STEP_PX;
}

/** The point's distance to the segment (the press's pick's measure). */
function distanceToSegment(point: RoutePoint, from: RoutePoint, to: RoutePoint): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - from.x, point.y - from.y);
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

/**
 * The route's segment nearest the point (the index over the vertices — the
 * segment `i` stands between `points[i]` and `points[i + 1]`): the STUB's
 * runs (the first / the last segment — the port's attachment) stand the
 * PORT-ADJACENT run's pick (the press at the line's start / end drags the
 * line as near the figure — the adjacent run's parallel move's jog's stand),
 * so the pick stands the inner runs' indices only.
 */
function nearestSegmentOf(points: readonly RoutePoint[], point: RoutePoint, reach: number): number | null {
  let best: number | null = null;
  let bestDistance = reach;
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    if (from === undefined || to === undefined) continue;
    if (segmentAxisOf(from, to) === null) continue;
    const distance = distanceToSegment(point, from, to);
    if (distance <= bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  if (best === 0) return 1;
  if (best === points.length - 2) return points.length - 3;
  return best;
}

/** The point moved by `delta` along the run's movable axis. */
function shifted(point: RoutePoint, axis: "x" | "y", delta: number): RoutePoint {
  return axis === "x" ? { x: point.x + delta, y: point.y } : { x: point.x, y: point.y + delta };
}

/**
 * The route's NEAREST point (the straight line's SEED press): the press's
 * point clamps to the route's own runs (the projection over the nearest
 * run, the run's end over the reach's tail), the run's index stands the
 * seed's INSERT position over the stored waypoints (the run `i` stands
 * between `route[i]` and `route[i+1]`, and the new waypoint lands at the
 * `points` index `i`). `null` over the reach's miss.
 */
function nearestRoutePointOf(
  route: readonly RoutePoint[],
  point: RoutePoint,
  reach: number
): { index: number; point: RoutePoint } | null {
  let best: { index: number; point: RoutePoint } | null = null;
  let bestDistance = reach;
  for (let i = 0; i < route.length - 1; i += 1) {
    const from = route[i];
    const to = route[i + 1];
    if (from === undefined || to === undefined) continue;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSq = dx * dx + dy * dy;
    const t =
      lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq));
    const px = from.x + t * dx;
    const py = from.y + t * dy;
    const distance = Math.hypot(point.x - px, point.y - py);
    if (distance <= bestDistance) {
      best = { index: i, point: { x: px, y: py } };
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The route with the segment moved parallel by `delta`: the run's own
 * vertices take the new coordinate; a vertex that stands the port's
 * attachment (the route's stub end — the first / the last inner vertex) or
 * a COLLINEAR run keeps its place and a JOG vertex lands beside it, so the
 * line still leaves / enters the port along its normal and the collinear
 * neighbour's line stays orthogonal (the vertex moved out of its line would
 * tilt it). The port points themselves stand unchanged.
 */
function moveSegmentRoute(points: readonly RoutePoint[], index: number, delta: number): RoutePoint[] {
  const from = points[index];
  const to = points[index + 1];
  if (from === undefined || to === undefined || delta === 0) return [...points];
  const axis = segmentAxisOf(from, to);
  if (axis === null) return [...points];
  // The port's own attachment run (the first / the last segment) is fixed.
  if (index <= 0 || index >= points.length - 2) return [...points];
  const startFixed = index === 1 || collinearRuns(points[index - 1]!, from, to);
  const endFixed = index + 1 === points.length - 2 || collinearRuns(from, to, points[index + 2]!);
  const next: RoutePoint[] = [];
  for (let i = 0; i < points.length; i += 1) {
    // The fixed vertex's jogs stand beside it (the run's moved stand
    // between the jogs over the both-fixed stand — the flat line's
    // staircase).
    if (i === index + 1) {
      if (startFixed) next.push(shifted(points[index]!, axis, delta));
      if (endFixed) next.push(shifted(points[index + 1]!, axis, delta));
    }
    const point = { ...points[i]! };
    if (i === index && !startFixed) point[axis] += delta;
    if (i === index + 1 && !endFixed) point[axis] += delta;
    next.push(point);
  }
  return next;
}

/**
 * The route without its redundant vertices: duplicates, zero-length runs and
 * the collinear middles drop — two parallel runs aligned into one line become
 * one piece (the merge the release stands).
 */
function simplifyRoute(points: readonly RoutePoint[]): RoutePoint[] {
  const deduped: RoutePoint[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (last !== undefined && last.x === point.x && last.y === point.y) continue;
    deduped.push({ x: point.x, y: point.y });
  }
  const simplified: RoutePoint[] = [];
  for (const point of deduped) {
    // A middle point over the straight run of its neighbours (the same axis,
    // the same coordinate) stands redundant.
    const before = simplified[simplified.length - 2];
    const last = simplified[simplified.length - 1];
    const collinear =
      before !== undefined &&
      last !== undefined &&
      ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y));
    if (collinear) simplified.pop();
    simplified.push(point);
  }
  return simplified;
}

/** The non-diagonal guard (the axis-aligned run stands as committed). */
const isDiagonal = (from: RoutePoint, to: RoutePoint): boolean => from.x !== to.x && from.y !== to.y;

/**
 * The START's ATTACHMENT run (the stub's neighbour) over the moved anchor:
 * the diagonal run stands the corner's insert at the STUB's column / row —
 * the exit run stands the stub's line (the line leaves the port along its
 * normal, the corner slides with the port over the shape's move). The free
 * endpoint (the zero normal) stands the run as committed (its point is the
 * line's own end — the stored stand, no axis to re-orth over).
 */
function reorthStartRun(from: RoutePoint, to: RoutePoint, endpoint: EndpointPoint): RoutePoint[] {
  if ((endpoint.nx === 0 && endpoint.ny === 0) || !isDiagonal(from, to)) return [from, to];
  return endpoint.ny !== 0 ? [from, { x: to.x, y: from.y }, to] : [from, { x: from.x, y: to.y }, to];
}

/**
 * The END's ATTACHMENT run (the stub's neighbour) over the moved anchor:
 * the diagonal run stands the corner's insert at the STUB's column / row —
 * the approach run stands the stub's line (the line enters the port along
 * its normal), the previous run keeps its line (the corner slides with the
 * port over the shape's move). The free endpoint stands the run as
 * committed (the zero normal's stand).
 */
function reorthEndRun(from: RoutePoint, to: RoutePoint, endpoint: EndpointPoint): RoutePoint[] {
  if ((endpoint.nx === 0 && endpoint.ny === 0) || !isDiagonal(from, to)) return [from, to];
  return endpoint.ny !== 0 ? [from, { x: from.x, y: to.y }, to] : [from, { x: to.x, y: from.y }, to];
}

/**
 * The route's full vertex list with the ATTACHMENT runs' re-orthogonal
 * corners: `[a] + [aOut, corner?, P1] + [P2..Pn-1] + [Pn, corner?, bIn] +
 * [b]` — the canonical stand (the explicit stub's vertices, the segment
 * editing's pick / move / commit space). The single bend (P1 = Pn) stands
 * no duplicate (the head's tail is the tail's head). The unsimplified stand
 * over the re-orth's corners: the drawn stand deduplicates (the look
 * preserved), the commit's filter stands the stub's points' identity.
 */
function reorthRoute(
  a: RoutePoint,
  aOut: RoutePoint,
  bends: readonly RoutePoint[],
  bIn: RoutePoint,
  b: RoutePoint,
  start: EndpointPoint,
  end: EndpointPoint
): RoutePoint[] {
  if (bends.length === 0) return [a, aOut, bIn, b];
  const first = bends[0]!;
  const last = bends[bends.length - 1]!;
  const head = reorthStartRun(aOut, first, start);
  const tail = reorthEndRun(last, bIn, end);
  const middle = bends.slice(1, -1);
  return first === last ? [a, ...head, ...tail.slice(1), b] : [a, ...head, ...middle, ...tail, b];
}

/**
 * The route the reader adjusted, materialized over the EXPLICIT stub
 * vertices (the zero-length stub's stand over the free point): the stored
 * bends hold the middle (the world position's stand — the endpoint's anchor
 * moved with the shape), the stub's points stand the attachment (the
 * parallel move's jog's stand), and the ATTACHMENT runs re-orthogonalize
 * (the moved anchor's diagonal run stands the corner's insert — the line
 * leaves / enters the port along its normal, the bends keep their position).
 */
function customRouteOf(
  a: EndpointPoint,
  b: EndpointPoint,
  aOut: RoutePoint,
  bIn: RoutePoint,
  bends: readonly [number, number][]
): RoutePoint[] {
  return reorthRoute(
    a,
    aOut,
    bends.map(([x, y]): RoutePoint => ({ x, y })),
    bIn,
    b,
    a,
    b
  );
}

export {
  SEGMENT_DRAG_STEP_PX,
  collinearRuns,
  customRouteOf,
  nearestRoutePointOf,
  nearestSegmentOf,
  moveSegmentRoute,
  reorthEndRun,
  reorthRoute,
  reorthStartRun,
  segmentAxisOf,
  simplifyRoute,
  steppedSegmentDelta,
};
