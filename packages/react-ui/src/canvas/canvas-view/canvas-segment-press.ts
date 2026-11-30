/** The orthogonal connector's SEGMENT press: a press on the line's straight
 *  run — the segment nearest the point, within the stroke's band — opens the
 *  segment drag (the run moves PARALLEL to itself in the stepped offsets, the
 *  release commits the adjusted route as the line's stored bends). The press
 *  elsewhere on the line (the port attachment runs, the endpoint bands)
 *  stands the plain select. The read-only modes stand no session. */
import type { PointerEvent as ReactPointerEvent } from "react";

import type { BlockId } from "docblocks-core";

import { connectorLineGeometryOf } from "../connector-line-geometry";
import { nearestSegmentOf, segmentAxisOf } from "../connector-segment";
import type { CanvasSession } from "../viewport";
import { HIT_TOL_PX } from "./canvas-hit-config";
import type { CanvasSessionContext } from "./canvas-session-context";

/** The empty session (the press reads the committed route, no preview). */
const NO_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

/**
 * Opens the segment drag over the pressed connector: true when the press
 * stood on a movable run (the caller keeps the pointer capture and the
 * session's release), false otherwise.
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
  if ((block.attrs?.variant ?? "straight") !== "orthogonal") return false;
  const surface = ctx.surfaces.find((entry) => entry.children.includes(id));
  if (surface === undefined) return false;
  const geometry = connectorLineGeometryOf(id, block, surface.children, ctx.blocks, NO_SESSION);
  if (geometry === null || geometry.points.length < 3) return false;
  const reach = HIT_TOL_PX / ctx.viewport.zoom + (block.attrs?.strokeWidth ?? 1) / 2;
  const index = nearestSegmentOf(geometry.points, world, reach);
  if (index === null) return false;
  const from = geometry.points[index];
  const to = geometry.points[index + 1];
  if (from === undefined || to === undefined) return false;
  const axis = segmentAxisOf(from, to);
  if (axis === null) return false;
  const container = ctx.containerRef.current;
  container?.setPointerCapture?.(event.pointerId);
  ctx.viewport.beginConnectorSegment(id, index, axis, ctx.centerRelativePoint(event));
  return true;
}

export { beginSegmentPress };
