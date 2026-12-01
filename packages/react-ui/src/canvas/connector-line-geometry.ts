/** The canvas connector's line geometry: the path's resolution over the
 * endpoints' stand (the legacy's box path's byte parity over the stored
 * attrs, the resolved point's path over the port / the free endpoint / the
 * drag, the stored waypoints' priority) + the live preview's boxes (the
 * in-flight move / resize's stand — ./connector-live). `null` over the
 * unresolvable endpoint (the caller stands its data-missing). The content's
 * stand (the line's SVG, the arrowheads, the connect badge) stands over
 * ./connector-line. */
import type { Block, BlockId, ConnectorBlock } from "docblocks-core";

import { connectorObstacleBoxes, previewBlocksOf } from "./connector-live";
import { parseSectorEntries, sectorRouteGeometryOf } from "./connector-sector-geometry";
import { moveSegmentRoute, reorthRoute, simplifyRoute } from "./connector-segment";
import type { EndpointPoint } from "./geometry";
import {
  PORT_NORMAL,
  connectorPath,
  connectorPathPoints,
  edgePointOf,
  effectiveGeometry,
  endpointBoxOf,
  endpointPointOf,
  orthoStubOf,
  routePathOf,
} from "./geometry";
import type { ConnectorPath } from "./geometry";
import type { CanvasSession } from "./viewport";

/** The line's resolved geometry (the caller's content's input). */
interface ConnectorLineGeometry {
  /** The path's `d` (the surface's center-anchor space). */
  path: string;
  /** The path's SEAT (the label's chip / the toolbar's anchor): the
   *  longest run's mid over the route's own vertices, projected onto the
   *  drawn line — the seat never stands off the drawn line. */
  mid: { x: number; y: number };
  /** The start's draw point (the badge's endpoint drag's stand). */
  startDraw: EndpointPoint;
  /** The end's draw point (the badge's endpoint drag's stand). */
  endDraw: EndpointPoint;
  /** Whether this line's endpoint drag stands in flight. */
  dragging: boolean;
  /** The route's vertices — the segment editing's pick / move / commit
   *  space (the orthogonal's CANONICAL stand — the explicit stub's
   *  vertices included: the legacy plain-ref pair stands the port's point
   *  doubled at each end; the DRAWN `d` deduplicates the same route).
   *  [] over the straight / curved variants and the legacy's stand. */
  points: { x: number; y: number }[];
  /** The route's stub points (the endpoint's outward normal's offset; the
   *  endpoint's own point over the zero-normal / the legacy stand) — the
   *  segment's release's bends' extraction (the stub's points' filter over
   *  the inner vertices).
   */
  stubs: { start: { x: number; y: number }; end: { x: number; y: number } };
  /** The solver's dead sectors (the extent ≤ 0 over this resolution — the
   *  gesture's release's / the commit's data's prune's stand; [] over the
   *  non-sector's stands). */
  deadSectors: number[];
}

function connectorLineGeometryOf(
  connectorId: BlockId,
  block: ConnectorBlock,
  childIds: readonly BlockId[],
  blocks: Record<BlockId, Block>,
  session: CanvasSession
): ConnectorLineGeometry | null {
  const attrs = block.attrs;
  if (attrs === undefined) return null; // lenient data without attrs: no line

  const { endpointDrag, endpointPreview, segmentDrag } = session;
  // The live segment drag of THIS line (the orthogonal run's parallel move).
  const segment =
    segmentDrag !== null && segmentDrag.connectorId === connectorId
      ? { index: segmentDrag.index, delta: segmentDrag.delta }
      : null;
  // The live geometry: the in-flight move / resize previews stand the
  // endpoint resolution + the obstacles' boxes (the lines follow the
  // items mid-drag — the release commit stands the same geometry in the
  // doc; the line and the item stand from one number).
  const previewBlocks = previewBlocksOf(session, blocks, childIds);
  const obstacleBoxes = connectorObstacleBoxes(previewBlocks, childIds);

  // The two-pass resolution (the endpoint shape).
  const startBox = endpointBoxOf(attrs.start, childIds, previewBlocks);
  const endBox = endpointBoxOf(attrs.end, childIds, previewBlocks);
  const startFree =
    attrs.start.x !== undefined && attrs.start.y !== undefined ? { x: attrs.start.x, y: attrs.start.y } : null;
  const endFree = attrs.end.x !== undefined && attrs.end.y !== undefined ? { x: attrs.end.x, y: attrs.end.y } : null;
  const startToward = endBox !== null ? { x: endBox.x, y: endBox.y } : (endFree ?? { x: 0, y: 0 });
  const endToward = startBox !== null ? { x: startBox.x, y: startBox.y } : (startFree ?? { x: 0, y: 0 });
  // The resolution stands the stored attrs (the previewed blocks): a
  // free point with a port stands the frozen direction (the normal),
  // a block ref the port / the legacy anchor.
  const startPoint = endpointPointOf(attrs.start, childIds, previewBlocks, startToward);
  const endPoint = endpointPointOf(attrs.end, childIds, previewBlocks, endToward);
  if (startPoint === null || endPoint === null) return null; // skipped: the wrapper carries data-missing

  const dragging = endpointDrag !== null && endpointDrag.connectorId === connectorId;
  const snapPoint = (which: "start" | "end"): EndpointPoint | null => {
    if (!dragging || endpointDrag === null || endpointDrag.which !== which || endpointPreview === null) {
      return null;
    }
    const snap = endpointPreview.snap;
    const point = { x: endpointPreview.point.x, y: endpointPreview.point.y };
    if (snap === null) {
      // The frozen direction: the stored endpoint's resolved normal
      // (startPoint / endPoint stand the stored attrs — the drag stands
      // no doc write).
      const stored = which === "start" ? startPoint : endPoint;
      return { ...point, nx: stored.nx, ny: stored.ny };
    }
    const sibling = previewBlocks[snap.blockId];
    if (sibling === undefined) return { ...point, nx: 0, ny: 0 };
    const p = edgePointOf(effectiveGeometry(sibling), snap.port, snap.t);
    const normal = PORT_NORMAL[snap.port];
    return { x: p.x, y: p.y, nx: normal.nx, ny: normal.ny };
  };
  const startDraw: EndpointPoint =
    dragging && endpointDrag !== null && endpointDrag.which === "start"
      ? (snapPoint("start") ?? startPoint)
      : startPoint;
  const endDraw: EndpointPoint =
    dragging && endpointDrag !== null && endpointDrag.which === "end" ? (snapPoint("end") ?? endPoint) : endPoint;

  // The straight line's waypoints' polyline endpoints stand the RESOLVED
  // points (the edge anchor over the plain ref — the waypoint-LESS line's
  // own endpoints, the port / the free endpoint's own points): the line's
  // endpoints stand UNCHANGED when a waypoint is added (the bend's stand
  // off the endpoints). A line whose endpoint is in a drag stands the
  // live point over the points (the live re-draw — the box path would
  // stand the line off the preview point).
  const legacy =
    startBox !== null &&
    endBox !== null &&
    startFree === null &&
    endFree === null &&
    attrs.start.port === undefined &&
    attrs.end.port === undefined &&
    !dragging;
  // The waypoint's drag stands the live point in the route's own order (the
  // line follows the handle — the release commits the same position); the
  // seeded waypoint (the straight line's press-drag) stands the live point
  // INSERTED at its route index (the release commits the insert).
  const storedPoints: [number, number][] = attrs.points ?? [];
  const waypointDrag =
    dragging && endpointDrag !== null && endpointDrag.which === "waypoint" && endpointPreview !== null
      ? endpointDrag
      : null;
  const waypointIndex = waypointDrag !== null ? waypointDrag.index : undefined;
  const livePoint = endpointPreview !== null ? { x: endpointPreview.point.x, y: endpointPreview.point.y } : null;
  const points: [number, number][] =
    waypointDrag === null || waypointIndex === undefined || livePoint === null
      ? storedPoints
      : waypointDrag.seeded
        ? [...storedPoints.slice(0, waypointIndex), [livePoint.x, livePoint.y], ...storedPoints.slice(waypointIndex)]
        : storedPoints.map(([x, y], index): [number, number] =>
            index === waypointIndex ? [livePoint.x, livePoint.y] : [x, y]
          );
  const variant = attrs.variant ?? "straight";
  // The stored bends stand per variant: the straight line's waypoints, the
  // orthogonal line's custom route (the reader's own — the automatic
  // avoidance stands off); the curved line carries none (the variant switch
  // drops them). The in-flight move / resize's auto parts stand the LIVE
  // re-route over the per-frame geometry (the line follows the figure — the
  // strict total order's deterministic's stand over the flicker).
  const custom = variant === "curved" ? [] : points;
  // The user's FIXED sectors (the sector's model): the lenient read
  // (the malformed entry's drop — the validator's shape's parity). The
  // stored `points` stand the legacy's priority (the old line's current
  // mode over the next commit's conversion's stand).
  const sectorEntries = parseSectorEntries(attrs.sectors, variant);
  // The legacy plain-ref pair's ORTHOGONAL line (the pre-variant look
  // preserved): the route stands over the EXPLICIT zero-stub's canonical
  // vertices (the port's point doubled at each end — the port-adjacent runs
  // stand the segment's pick over the jog's stand, and the release's commit
  // space matches the press' index space); the stored bends (if any) stand
  // the reader's own middle. The DRAWN `d` simplifies back to the stub-less
  // elbow.
  // The FIXED sectors' resolution (the new model): the carrier lines'
  // absolute stand over the obstacles, the auto's links' re-routing (the
  // boundary's corners slide over the lines); the in-flight parallel's
  // drag stands the dragged run's carrier line shifted by the delta (the
  // auto run's stand — the NEW sector's stand). `null` over the points'
  // legacy stand (the stored bends' priority — the old line's current mode
  // over the next commit's conversion) and the pure AUTO line (the legacy
  // auto route's stand).
  const sector =
    variant === "orthogonal" && custom.length === 0
      ? sectorRouteGeometryOf({ entries: sectorEntries, segment, startDraw, endDraw, obstacles: obstacleBoxes })
      : null;
  if (legacy && variant === "orthogonal") {
    // The FIXED sectors' stand (the sector's data over the plain-ref's
    // pair — the port's normal's stubs' parity, the legacy's box elbow's
    // stand dropped over the sector's data). The no-sectors' line keeps
    // the legacy's look (the box's elbow, the zero stub's space).
    if (sector !== null) {
      return {
        path: sector.path.d,
        mid: sector.path.mid,
        startDraw,
        endDraw,
        dragging,
        points: sector.path.points.map((point) => ({ x: point.x, y: point.y })),
        stubs: { start: orthoStubOf(startDraw), end: orthoStubOf(endDraw) },
        deadSectors: sector.dead,
      };
    }
    // The LEGACY stand (the zero stub's explicit vertices): the stored bends
    // (the reader's own middle) stand the ATTACHMENT runs' re-orthogonalization
    // over the moved shape (the bends keep their world position, the line
    // leaves / enters the port along its normal). The no-bend's stand — the
    // box's own elbow (the legacy's look preserved).
    const routeBends = custom.length > 0 ? custom : null;
    const basePoints: { x: number; y: number }[] =
      routeBends !== null && routeBends.length > 0
        ? reorthRoute(
            startPoint,
            startPoint,
            routeBends.map(([x, y]): { x: number; y: number } => ({ x, y })),
            endPoint,
            endPoint,
            startPoint,
            endPoint
          ).map((point) => ({ x: point.x, y: point.y }))
        : connectorPath(startBox, endBox, variant).points;
    const first = basePoints[0]!;
    const last = basePoints[basePoints.length - 1]!;
    const canonical: { x: number; y: number }[] = [
      { x: first.x, y: first.y },
      { x: first.x, y: first.y },
      ...basePoints.slice(1),
      { x: last.x, y: last.y },
    ];
    const moved = segment === null ? canonical : moveSegmentRoute(canonical, segment.index, segment.delta);
    const drawn = simplifyRoute(moved);
    return {
      path: drawn.map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" "),
      // The seat over the line's OWN vertices (the canonical's stand — the
      // zero stub's collapse stands the box route's mid).
      mid: routePathOf(moved, { x: last.x, y: last.y }).mid,
      startDraw,
      endDraw,
      dragging,
      // The pick / move / commit space: the canonical stand (the stub's
      // points present — the jog's insert's stand).
      points: moved.map((point) => ({ x: point.x, y: point.y })),
      // The stub's points stand the route's own port points (the zero-length
      // stub — the release's commit's filter over the inner vertices).
      stubs: { start: { x: first.x, y: first.y }, end: { x: last.x, y: last.y } },
      deadSectors: [],
    };
  }
  const resolved = ((): ConnectorPath => {
    if (sector !== null) return sector.path;
    if (custom.length > 0) {
      return variant === "straight"
        ? // The straight line's waypoints: the polyline through them (the
          // endpoints stand the resolved points — the waypoint-less line's
          // own, the line's ends stand unchanged over the bend's add).
          connectorPathPoints({ ...startDraw, nx: 0, ny: 0 }, { ...endDraw, nx: 0, ny: 0 }, "straight", { custom })
        : // The orthogonal line's reader-set route (the avoidance off).
          connectorPathPoints(startDraw, endDraw, variant, { custom, segment });
    }
    if (legacy) {
      // The legacy box path (the plain-ref pair — the pre-variant look
      // preserved): the live segment drag stands over its own vertices.
      const base = connectorPath(startBox, endBox, variant);
      return segment === null
        ? base
        : routePathOf(moveSegmentRoute(base.points, segment.index, segment.delta), base.end);
    }
    return connectorPathPoints(startDraw, endDraw, variant, { obstacles: obstacleBoxes, segment });
  })();

  return {
    path: resolved.d,
    mid: resolved.mid,
    startDraw,
    endDraw,
    dragging,
    // The pick / move / commit space: the canonical stand (the explicit
    // stub's vertices — the jog's insert's stand). The draw's stand
    // (`path`) deduplicates them.
    points: resolved.points.map((point) => ({ x: point.x, y: point.y })),
    // The stub's points over the drawn route's own stand: the anchored
    // endpoint stands the outward normal's offset, the free point its own
    // point — the release's commit filters them out of the route's inner
    // vertices.
    stubs: {
      start: orthoStubOf(startDraw),
      end: orthoStubOf(endDraw),
    },
    deadSectors: sector?.dead ?? [],
  };
}

export { connectorLineGeometryOf };
export type { ConnectorLineGeometry };
