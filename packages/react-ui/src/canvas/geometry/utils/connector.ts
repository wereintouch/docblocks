/**
 * The connector's path over its RESOLVED endpoint points (the free-port
 * generalization of the box-to-box `connectorPath`): the variant's shape —
 * the straight segment (the stored bends stand the polyline), the orthogonal
 * route (`./ortho-route`: the port stubs, the reader's bends, the obstacle
 * avoidance), the curved bow.
 */
import type { ConnectorPath, ConnectorVariant, EndpointPoint, RoutePoint } from "../models";
import type { ConnectorPathOptions } from "./connector-options";
import { orthoRouteOf } from "./ortho-route";
import { cubicMid, longestSegmentMid } from "./route";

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

/** The route's path stand over its vertices (the `d` + the label's seat). */
function routePathOf(points: readonly RoutePoint[], end: { x: number; y: number }): ConnectorPath {
  const d = points.map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  return {
    d,
    end: { x: end.x, y: end.y },
    // The seat stands on the polyline's longest run (the visible line — not
    // the stubs, not the endpoints' straight mid).
    mid: longestSegmentMid(points),
    points: points.map((point) => ({ x: point.x, y: point.y })),
  };
}

export { connectorPathPoints, routePathOf };
