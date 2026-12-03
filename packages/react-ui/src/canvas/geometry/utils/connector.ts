/**
 * The connector's path over its RESOLVED endpoint points (the free-port
 * generalization of the box-to-box `connectorPath`): the variant's shape —
 * the straight segment (the stored bends stand the polyline), the orthogonal
 * route (`./ortho-route`: the port stubs, the reader's bends, the obstacle
 * avoidance), the curved bow.
 */
import { simplifyRoute } from "../../connector-segment";
import { ORTHO_STUB_PX } from "../constants";
import type { ConnectorPath, ConnectorVariant, EndpointPoint, RoutePoint } from "../models";
import type { ConnectorPathOptions } from "./connector-options";
import { orthoRouteOf } from "./ortho-route";
import { cubicMid, longestSegmentMid } from "./route";

/**
 * The orthogonal endpoint's STUB point: the anchored endpoint (the non-zero
 * normal) stands the outward normal's offset beyond the port point; the free
 * point (the zero normal) stands its own point (the zero-length stub's
 * stand).
 */
function orthoStubOf(point: EndpointPoint): RoutePoint {
  if (point.nx === 0 && point.ny === 0) return { x: point.x, y: point.y };
  return { x: point.x + point.nx * ORTHO_STUB_PX, y: point.y + point.ny * ORTHO_STUB_PX };
}

/**
 * The connector's path over the RESOLVED endpoint points — the free-port
 * generalization of the box-to-box `connectorPath`: the straight segment (the
 * stored bends stand the polyline through them), the orthogonal route
 * (`./ortho-route`: the port stubs, the reader's bends, the automatic
 * avoidance), and the cubic bow (the control points ride the endpoints'
 * outward normals — a free point's zero normal bows perpendicular to the
 * segment).
 */
function connectorPathPoints(
  a: EndpointPoint,
  b: EndpointPoint,
  variant: ConnectorVariant,
  options: ConnectorPathOptions = {}
): ConnectorPath {
  const { custom } = options;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (variant === "straight") {
    // The custom bends (the waypoints) stand on the straight run — the
    // polyline through them, the endpoints' own points at the ends.
    const polyline: RoutePoint[] =
      custom !== undefined && custom.length > 0 ? [a, ...custom.map(([x, y]) => ({ x, y })), b] : [a, b];
    const d = polyline.map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    return { d, end: { x: b.x, y: b.y }, mid: longestSegmentMid(polyline), points: [] };
  }
  if (variant === "orthogonal") {
    if (b.x - a.x === 0 && b.y - a.y === 0) {
      return { d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, end: { x: b.x, y: b.y }, mid, points: [] };
    }
    return routePathOf(orthoRouteOf(a, b, options), b);
  }
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const reach = dist / 3;
  // The free point's zero normal bows out perpendicular to the segment
  // (both control points on the same side — the line bows to one side,
  // the deterministic side: the segment direction rotated -90°).
  const perp = dist === 0 ? { nx: 0, ny: 1 } : { nx: (b.y - a.y) / dist, ny: -(b.x - a.x) / dist };
  const aNormal = a.nx === 0 && a.ny === 0 ? perp : { nx: a.nx, ny: a.ny };
  const bNormal = b.nx === 0 && b.ny === 0 ? perp : { nx: b.nx, ny: b.ny };
  const c1 = { x: a.x + aNormal.nx * reach, y: a.y + aNormal.ny * reach };
  const c2 = { x: b.x + bNormal.nx * reach, y: b.y + bNormal.ny * reach };
  // The seat stands on the curve's own midpoint (the bezier's t = 0.5) — the
  // endpoints' straight mid stands in the air off the bow (the label
  // sits on the curve, not on the chord).
  return {
    d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`,
    end: { x: b.x, y: b.y },
    mid: cubicMid(a, c1, c2, b),
    points: [],
  };
}

/**
 * The seat's on-line guard: the point's stand over the polyline within
 * `eps` (the segment's clamp's distance). The drawn stand's collapse (the
 * backtrack's spike's shrink over the moved endpoint) can pull the
 * canonical seat off the drawn line — where the projection's stand.
 */
function pointOnRoute(point: { x: number; y: number }, points: readonly RoutePoint[], eps: number): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) {
      if (Math.hypot(point.x - a.x, point.y - a.y) <= eps) return true;
      continue;
    }
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
    if (Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)) <= eps) return true;
  }
  return false;
}

/** The nearest point of `point` over the polyline (the segments' clamps). */
function nearestPointOnRoute(point: { x: number; y: number }, points: readonly RoutePoint[]): { x: number; y: number } {
  let best = { x: point.x, y: point.y };
  let bestDist = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = (point.x - px) * (point.x - px) + (point.y - py) * (point.y - py);
    if (dist < bestDist) {
      bestDist = dist;
      best = { x: px, y: py };
    }
  }
  return best;
}

/**
 * The route's path stand over its vertices: the DRAWN `d` stands the
 * SIMPLIFIED stand (the collinear middles drop — a run that would backtrack
 * over its neighbour (the moved endpoint's own stand) shrinks to the stub's
 * line instead of spiking; the stub's zero runs collapse). The label's seat
 * stands the DEDUPLICATED route's longest run (the stub's short runs keep
 * the seat off the line's ends — the simplified stand's merged run would
 * shift it) and stands PROJECTED onto the drawn polyline when the
 * backtrack's collapse pulls it off the line (the seat is always on the
 * drawn line — the chip never floats in the air). The `points` output stands
 * the route's OWN vertices (the segment editing's pick / move / commit space
 * — the explicit stub's stand kept).
 */
function routePathOf(points: readonly RoutePoint[], end: { x: number; y: number }): ConnectorPath {
  const deduped: RoutePoint[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (last !== undefined && last.x === point.x && last.y === point.y) continue;
    deduped.push(point);
  }
  const drawn = simplifyRoute(points);
  const d = drawn.map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const seat = longestSegmentMid(deduped);
  return {
    d,
    end: { x: end.x, y: end.y },
    mid: pointOnRoute(seat, drawn, 0.01) ? seat : nearestPointOnRoute(seat, drawn),
    points: points.map((point) => ({ x: point.x, y: point.y })),
  };
}

export { connectorPathPoints, orthoStubOf, routePathOf };
