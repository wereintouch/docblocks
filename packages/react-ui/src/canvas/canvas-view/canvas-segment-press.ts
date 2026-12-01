/** The connector line's SEGMENT press: over the orthogonal line's straight
 *  run — the segment nearest the point, within the stroke's band — opens
 *  the segment drag (the run moves PARALLEL to itself in the stepped
 *  offsets, the release commits the adjusted route as the line's stored
 *  bends). The press over the port's stub run (the line's start / end,
 *  near the figure) stands the port-adjacent run's pick (the line drags
 *  as near the figure). Over the straight line's own reach — the press
 *  near an ENDPOINT (the arrow's zone) stands the endpoint's drag (the
 *  re-anchor), the press in the middle seeds a WAYPOINT at the press's
 *  clamp (the route's nearest point) and drags it (the release commits
 *  the insert in one write; the no-drag release writes nothing). The
 *  read-only modes stand no session. */
import type { PointerEvent as ReactPointerEvent } from "react";

import type { BlockId } from "docblocks-core";

import { connectorLineGeometryOf } from "../connector-line-geometry";
import { nearestRoutePointOf, nearestSegmentOf, segmentAxisOf } from "../connector-segment";
import { flattenPath } from "../shape-contour";
import type { CanvasSession } from "../viewport";
import { HIT_TOL_PX } from "./canvas-hit-config";
import type { CanvasSessionContext } from "./canvas-session-context";
import { CONNECTOR_HANDLE_HIT_RADIUS_PX } from "./constants";

/** The empty session (the press reads the committed route, no preview). */
const NO_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

/**
 * Opens the line's drag over the pressed connector: the orthogonal run's
 * segment drag OR the straight line's waypoint seed (the press's clamp's
 * point, the run's insert index). True when the press stood on a movable
 * run (the caller keeps the pointer capture and the session's release),
 * false otherwise.
 */
function beginSegmentPress(
  ctx: CanvasSessionContext,
  event: ReactPointerEvent<HTMLDivElement>,
  id: BlockId,
  world: { x: number; y: number }
): boolean {
  if (ctx.viewMode) return false;
  const block = ctx.doc.getBlock(id);
  if (block === null || block.type !== "connector") return false;
  const variant = block.attrs?.variant ?? "straight";
  const surface = ctx.surfaces.find((entry) => entry.children.includes(id));
  if (surface === undefined) return false;
  const reach = HIT_TOL_PX / ctx.viewport.zoom + (block.attrs?.strokeWidth ?? 1) / 2;

  // The straight line: the press-drag over the line's own reach. NEAR AN
  // ENDPOINT (the arrow's zone) it stands the ENDPOINT'S drag (the re-anchor —
  // the "nudge the arrow" contract; the free-angle's bend stands off there).
  // In the MIDDLE it seeds a WAYPOINT at the press's clamp over the DRAWN
  // route (the parsed path's stand; the release commits the insert in one
  // write, the no-drag release's no-write keeps the plain click's).
  if (variant !== "orthogonal") {
    if (variant !== "straight") return false;
    const geometry = connectorLineGeometryOf(id, block, surface.children, ctx.blocks, NO_SESSION);
    const route = geometry === null ? null : flattenPath(geometry.path);
    if (route === null || route.length < 2) return false;
    // The endpoint's re-anchor zone: the handle's hit radius widened to the
    // press's stand (the line's reach) — the press near the arrow moves the
    // arrow instead of seeding the line's middle.
    const endpointReach = (CONNECTOR_HANDLE_HIT_RADIUS_PX + 16) / ctx.viewport.zoom;
    const start = route[0];
    const end = route[route.length - 1];
    if (start !== undefined && Math.hypot(world.x - start.x, world.y - start.y) <= endpointReach) {
      // The press's default stands suppressed (the text under the pointer
      // would select over the drag — the item's press's parity).
      event.preventDefault();
      ctx.containerRef.current?.setPointerCapture?.(event.pointerId);
      ctx.viewport.beginConnectorEndpoint(id, "start", ctx.centerRelativePoint(event), event.clientX, event.clientY);
      return true;
    }
    if (end !== undefined && Math.hypot(world.x - end.x, world.y - end.y) <= endpointReach) {
      event.preventDefault();
      ctx.containerRef.current?.setPointerCapture?.(event.pointerId);
      ctx.viewport.beginConnectorEndpoint(id, "end", ctx.centerRelativePoint(event), event.clientX, event.clientY);
      return true;
    }
    const seed = nearestRoutePointOf(route, world, reach);
    if (seed === null) return false;
    event.preventDefault();
    ctx.containerRef.current?.setPointerCapture?.(event.pointerId);
    ctx.viewport.beginConnectorWaypoint(
      id,
      seed.index,
      ctx.centerRelativePoint(event),
      event.clientX,
      event.clientY,
      seed.point
    );
    return true;
  }

  const geometry = connectorLineGeometryOf(id, block, surface.children, ctx.blocks, NO_SESSION);
  if (geometry === null || geometry.points.length < 3) return false;
  const index = nearestSegmentOf(geometry.points, world, reach);
  if (index === null) return false;
  const from = geometry.points[index];
  const to = geometry.points[index + 1];
  if (from === undefined || to === undefined) return false;
  const axis = segmentAxisOf(from, to);
  if (axis === null) return false;
  // The press's default stands suppressed (the text under the pointer would
  // select over the drag — the item's press's parity).
  event.preventDefault();
  const container = ctx.containerRef.current;
  container?.setPointerCapture?.(event.pointerId);
  ctx.viewport.beginConnectorSegment(id, index, axis, ctx.centerRelativePoint(event));
  return true;
}

export { beginSegmentPress };
