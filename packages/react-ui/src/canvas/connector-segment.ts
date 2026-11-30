/**
 * The orthogonal connector's SEGMENT editing (the drawio-parity stand): a
 * press on a straight run picks the segment, a drag moves it PARALLEL to
 * itself in canvas-px steps, and the release merges the collinear runs (two
 * parallel pieces aligned into one line become one). A route the reader
 * adjusted stands CUSTOM: the stored points are the route's bends, so the
 * automatic obstacle avoidance stands off — the drawn route is the reader's.
 *
 * The route's vertices are the line's polyline: the port point, the stub's
 * outward point (an anchored endpoint stands one), the bends, the end's stub
 * point and the end point. The two runs at the ports (the stubs) are the
 * attachment: a parallel move of their neighbours inserts a jog instead of
 * moving the stub's point (the line still leaves the port along its normal).
 */
import type { RoutePoint } from "./geometry";

/** The parallel move's step (canvas px): the dragged run lands on the grid. */
const SEGMENT_DRAG_STEP_PX = 10;

/** The route's stub ends: the anchored endpoints stand the stub's point next
 *  to the port point (the movable runs start after it). */
interface StubEnds {
  first: boolean;
  last: boolean;
}

/** The run's movable axis: a vertical run moves in x, a horizontal one in y
 *  (null over a diagonal / a zero-length run — the route is orthogonal, so
 *  only a degenerate data stand bears one). */
function segmentAxisOf(from: RoutePoint, to: RoutePoint): "x" | "y" | null {
  if (from.x === to.x && from.y !== to.y) return "x";
  if (from.y === to.y && from.x !== to.x) return "y";
  return null;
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
 * segment `i` stands between `points[i]` and `points[i + 1]`): the port
 * attachment runs stand off the pick (a press on them selects the line), so
 * only the runs between the endpoints are returned.
 */
function nearestSegmentOf(points: readonly RoutePoint[], point: RoutePoint, reach: number): number | null {
  let best: number | null = null;
  let bestDistance = reach;
  for (let i = 1; i < points.length - 2; i += 1) {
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
  return best;
}

/** The point moved by `delta` along the run's movable axis. */
function shifted(point: RoutePoint, axis: "x" | "y", delta: number): RoutePoint {
  return axis === "x" ? { x: point.x + delta, y: point.y } : { x: point.x, y: point.y + delta };
}

/**
 * The route with the segment moved parallel by `delta`: the run's own
 * vertices take the new coordinate; a stub point (the run touches the port's
 * attachment) keeps its place and a JOG vertex lands beside it, so the line
 * still leaves / enters the port along its normal. The port points and the
 * attachment runs themselves stand unchanged.
 */
function moveSegmentRoute(
  points: readonly RoutePoint[],
  index: number,
  delta: number,
  stubEnds: StubEnds
): RoutePoint[] {
  const from = points[index];
  const to = points[index + 1];
  if (from === undefined || to === undefined || delta === 0) return [...points];
  const axis = segmentAxisOf(from, to);
  if (axis === null) return [...points];
  // The port's own attachment run (the first / the last segment) is fixed.
  if (index <= 0 || index >= points.length - 2) return [...points];
  const startStub = index === 1 && stubEnds.first;
  const endStub = index + 1 === points.length - 2 && stubEnds.last;
  const next: RoutePoint[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const point = { ...points[i]! };
    if (i === index && !startStub) point[axis] += delta;
    if (i === index + 1 && !endStub) point[axis] += delta;
    // The start's stub keeps its point: the jog lands before the run's far
    // vertex.
    if (startStub && i === 2) next.push(shifted(points[1]!, axis, delta));
    next.push(point);
  }
  // The end's stub keeps its point: the jog lands before the attachment.
  if (endStub) next.splice(next.length - 2, 0, shifted(points[points.length - 2]!, axis, delta));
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

/** The route's stored bends (the vertices between the stub ends). */
function routeBendsOf(points: readonly RoutePoint[], stubEnds: StubEnds): [number, number][] {
  const from = stubEnds.first ? 2 : 1;
  const to = stubEnds.last ? points.length - 2 : points.length - 1;
  return points.slice(from, Math.max(from, to)).map((point): [number, number] => [point.x, point.y]);
}

/**
 * The route the reader adjusted, materialized at the gesture: the stored
 * bends stand between the endpoints' stub points, so the drawn route keeps
 * the ports' normal attachment and the custom bends hold the middle.
 */
function customRouteOf(
  a: RoutePoint,
  b: RoutePoint,
  aOut: RoutePoint,
  bIn: RoutePoint,
  bends: readonly [number, number][],
  stubEnds: StubEnds
): RoutePoint[] {
  const points: RoutePoint[] = [a];
  if (stubEnds.first) points.push(aOut);
  for (const [x, y] of bends) points.push({ x, y });
  if (stubEnds.last) points.push(bIn);
  points.push(b);
  return simplifyRoute(points);
}

export {
  SEGMENT_DRAG_STEP_PX,
  customRouteOf,
  nearestSegmentOf,
  moveSegmentRoute,
  routeBendsOf,
  segmentAxisOf,
  simplifyRoute,
  steppedSegmentDelta,
};
export type { StubEnds };
