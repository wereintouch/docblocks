/** The orthogonal connector's SEGMENT session (the drawio-parity edit): a
 *  press on the line's straight run opens the session (the run re-draws live,
 *  parallel to itself in the stepped canvas-px offsets), the release commits
 *  the adjusted route as the connector's stored bends in one updateBlock —
 *  the route then stands CUSTOM (the automatic obstacle avoidance off) — or
 *  drops the bends when the route flattens back to the automatic stand. */
import type { Block, ConnectorSector, Doc } from "docblocks-core";

import { connectorLineGeometryOf } from "../connector-line-geometry";
import { SEGMENT_DRAG_STEP_PX, simplifyRoute } from "../connector-segment";
import { snapGrid } from "../grid";
import { findParentSurface } from "../insert";
import type { CanvasPoint } from "./models";
import type { CanvasSession, CanvasViewportStore } from "./viewport-store";

/** The in-flight session's data (the gesture's own — not the render state). */
interface SegmentSession {
  connectorId: string;
  /** The route's segment index (between the vertices `index` and `index + 1`). */
  index: number;
  /** The run's movable axis: a vertical run moves in x, a horizontal in y. */
  axis: "x" | "y";
  /** The pointer's canvas point at the press (the delta's measure). */
  pointer: CanvasPoint;
  /** The last stepped delta (canvas px). */
  delta: number;
}

/** The connector's surface siblings + their snapshots (the route's inputs). */
function surfaceOf(doc: Doc, connectorId: string): { children: string[]; blocks: Record<string, Block> } | null {
  const surfaceId = findParentSurface(doc, connectorId);
  if (surfaceId === null) return null;
  const children = doc.getChildren(surfaceId);
  const blocks: Record<string, Block> = {};
  for (const childId of children) {
    const child = doc.getBlock(childId);
    if (child !== null) blocks[childId] = child;
  }
  return { children, blocks };
}

/** The route's run's SPAN over a carrier line (the committed route's runs
 * 1..n-3 — the port's stub runs (the first / the last) stand excluded:
 * their line is the port's normal's line, not a sector's): the span's
 * min / max over the runs' BOTH ends (the run's direction's stand — a
 * right-to-left's run stands the same span) + the FIRST run's index (the
 * line's position over the route — the commit's path's order). `null` over
 * the absent / the degenerate span (the dead sector's stand). */
function spanOfLine(
  route: readonly { x: number; y: number }[],
  axis: "h" | "v",
  coord: number
): { min: number; max: number; position: number } | null {
  let min: number | null = null;
  let max: number | null = null;
  let position = -1;
  for (let i = 1; i < route.length - 2; i += 1) {
    const a = route[i]!;
    const b = route[i + 1]!;
    if (a.x === b.x && a.y === b.y) continue;
    const on =
      axis === "h"
        ? Math.abs(a.y - coord) <= 0.01 && Math.abs(b.y - coord) <= 0.01
        : Math.abs(a.x - coord) <= 0.01 && Math.abs(b.x - coord) <= 0.01;
    if (!on) continue;
    if (position === -1) position = i;
    const av = axis === "h" ? a.x : a.y;
    const bv = axis === "h" ? b.x : b.y;
    min = min === null ? Math.min(av, bv) : Math.min(min, av, bv);
    max = max === null ? Math.max(av, bv) : Math.max(max, av, bv);
  }
  if (min === null || max === null || snapGrid(min) === snapGrid(max)) return null;
  return { min: snapGrid(min), max: snapGrid(max), position };
}

/**
 * The commit's SECTORS over the committed route (the release's truth): the
 * dragged run stands the FIXED sector — the axis over the session's movable
 * axis (the vertical run's "x"'s stand the "v", the horizontal's "y"'s the
 * "h") + the carrier's line over the PRE-drag's run's line shifted by the
 * delta (the pre-route's index space — the post-drag's re-solution's
 * vertices stand no parity over the press's index) — the NEW sector's
 * stand over the auto run (the first's fix), and over the old line's
 * `points` the CONVERSION's stand (only the drag's run stands
 * fixed, the rest stands auto — the `points`' drop). The stored sectors'
 * extents stand re-derived over the committed route's spans (the
 * boundary's corners slid over the drag — the extent's update); the
 * span-less (the extent ≤ 0) stand the DEAD prune (the data's prune — the
 * sector leaves the data). The list stands the route's PATH order (the
 * first run's position over the committed route — the solver's traversal's
 * order's convergence). The lenient read's parity over the stored
 * shape's corrupt's entries.
 */
function commitSectorsOf(
  sectors: readonly ConnectorSector[] | undefined,
  session: SegmentSession,
  preRoute: readonly { x: number; y: number }[],
  postRoute: readonly { x: number; y: number }[]
): ConnectorSector[] {
  const axis: "h" | "v" = session.axis === "y" ? "h" : "v";
  const p = preRoute[session.index];
  const q = preRoute[session.index + 1];
  const preCoord =
    p !== undefined && q !== undefined && (axis === "h" ? p.y === q.y : p.x === q.x)
      ? axis === "h"
        ? p.y
        : p.x
      : null;
  const slots: { sector: ConnectorSector; position: number }[] = [];
  const draggedOffset = preCoord === null ? null : snapGrid(preCoord + session.delta);
  if (draggedOffset !== null) {
    const span = spanOfLine(postRoute, axis, draggedOffset);
    if (span !== null) {
      const from: [number, number] =
        axis === "h" ? [snapGrid(span.min), draggedOffset] : [draggedOffset, snapGrid(span.min)];
      const to: [number, number] =
        axis === "h" ? [snapGrid(span.max), draggedOffset] : [draggedOffset, snapGrid(span.max)];
      slots.push({ sector: { axis, offset: draggedOffset, from, to }, position: span.position });
    }
  }
  for (const sector of sectors ?? []) {
    if (sector === null || typeof sector !== "object") continue;
    const { axis: sAxis, offset, from, to } = sector;
    if ((sAxis !== "h" && sAxis !== "v") || typeof offset !== "number" || !Number.isFinite(offset)) continue;
    if (!Array.isArray(from) || !Array.isArray(to)) continue;
    // The dragged sector's stored stand stands replaced (the fresh's line
    // + the fresh's extent — the pre-drag's line's identity: the axis +
    // the line's coordinate).
    if (sAxis === axis && preCoord !== null && Math.abs(offset - preCoord) <= 0.01) continue;
    const span = spanOfLine(postRoute, sAxis, offset);
    if (span === null) continue; // the dead's prune (the extent ≤ 0)
    const snappedOffset = snapGrid(offset);
    const sFrom: [number, number] =
      sAxis === "h" ? [snapGrid(span.min), snappedOffset] : [snappedOffset, snapGrid(span.min)];
    const sTo: [number, number] =
      sAxis === "h" ? [snapGrid(span.max), snappedOffset] : [snappedOffset, snapGrid(span.max)];
    slots.push({ sector: { axis: sAxis, offset: snappedOffset, from: sFrom, to: sTo }, position: span.position });
  }
  // The route's PATH order (the first run's position over the committed
  // route — the solver's traversal's order's convergence; the ties' stand
  // the stable's array's order).
  slots.sort((u, v) => u.position - v.position);
  return slots.map((slot) => slot.sector);
}

/** The connector's segment-drag commands. */
function createSegmentSessions(store: CanvasViewportStore, doc: Doc) {
  const ref: { current: SegmentSession | null } = { current: null };

  /** The line's geometry over the live stand (the stored bends or the auto
   *  route, the dragged run moved): the route's vertices (the pick / move /
   *  commit space) + the stub's points (the commit's bends' extraction). The
   *  no-drag's stand (the committed geometry — the commit's pre-route's
   *  inputs) stands the empty segment.
   */
  const routeOf = (session: SegmentSession, dragged: boolean) => {
    const block = doc.getBlock(session.connectorId);
    if (block === null || block.type !== "connector") return null;
    const surface = surfaceOf(doc, session.connectorId);
    if (surface === null) return null;
    const live: CanvasSession = {
      movePreview: null,
      resizePreview: null,
      endpointDrag: null,
      endpointPreview: null,
      segmentDrag: dragged ? { connectorId: session.connectorId, index: session.index, delta: session.delta } : null,
    };
    return connectorLineGeometryOf(session.connectorId, block, surface.children, surface.blocks, live);
  };

  /** The gesture's stepping: the pointer's movement along the run's movable
   *  axis (canvas px) over the step grid. */
  const deltaOf = (session: SegmentSession, pointer: CanvasPoint, zoom: number): number => {
    const from = session.axis === "x" ? session.pointer.x : session.pointer.y;
    const to = session.axis === "x" ? pointer.x : pointer.y;
    return Math.round((to - from) / zoom / SEGMENT_DRAG_STEP_PX) * SEGMENT_DRAG_STEP_PX;
  };

  const beginConnectorSegment = (connectorId: string, index: number, axis: "x" | "y", pointer: CanvasPoint) => {
    ref.current = { connectorId, index, axis, pointer, delta: 0 };
    store.getState().setConnectorSegment({ connectorId, index, delta: 0 });
  };

  const moveConnectorSegment = (pointer: CanvasPoint) => {
    const session = ref.current;
    if (session === null) return;
    const state = store.getState();
    const delta = deltaOf(session, pointer, state.zoom);
    if (delta === session.delta) return;
    session.delta = delta;
    state.setConnectorSegment({ connectorId: session.connectorId, index: session.index, delta });
  };

  const cancelConnectorSegment = () => {
    ref.current = null;
    store.getState().setConnectorSegment(null);
  };

  const endConnectorSegment = () => {
    const session = ref.current;
    ref.current = null;
    const state = store.getState();
    state.setConnectorSegment(null);
    if (session === null || session.delta === 0) return;
    const block = doc.getBlock(session.connectorId);
    if (block === null || block.type !== "connector") return;
    const variant = block.attrs?.variant ?? "straight";
    const live = routeOf(session, true);
    if (live === null) return;
    if (variant === "orthogonal") {
      // The sector's model's commit: the drag's run stands the fixed's
      // sector (the `sectors`' write — the `points`' stand dropped: the
      // old line's conversion's stand, the auto's parts' "release"). The
      // pre-route's (the no-drag's geometry) index space stands the
      // press's parity over the dragged run's line.
      const pre = routeOf(session, false);
      if (pre === null) return;
      const sectors = commitSectorsOf(block.attrs?.sectors, session, pre.points, live.points);
      if (!block.attrs.points && !block.attrs.sectors && sectors.length === 0) return;
      try {
        doc.transact(() => {
          if (sectors.length === 0) doc.removeBlockAttr(session.connectorId, "sectors");
          else doc.updateBlock(session.connectorId, { sectors });
          doc.removeBlockAttr(session.connectorId, "points");
        });
      } catch {
        // A concurrent removal of the connector: the commit drops.
      }
      return;
    }
    // The committed bends: the route's inner vertices, the STUB's points
    // filtered out by identity (the canonical stand's zero-length stub
    // stands the port's own point — the duplicate filters with it),
    // simplified (the parallel runs aligned into one line merge into one
    // piece).
    const { start, end } = live.stubs;
    const bends = simplifyRoute(
      live.points
        .slice(1, -1)
        .filter((point) => (point.x !== start.x || point.y !== start.y) && (point.x !== end.x || point.y !== end.y))
    ).map((point): [number, number] => [snapGrid(point.x), snapGrid(point.y)]);
    try {
      doc.transact(() => {
        if (bends.length === 0) doc.removeBlockAttr(session.connectorId, "points");
        else doc.updateBlock(session.connectorId, { points: bends });
      });
    } catch {
      // A concurrent removal of the connector: the commit drops.
    }
  };

  return { beginConnectorSegment, moveConnectorSegment, endConnectorSegment, cancelConnectorSegment };
}

export { createSegmentSessions };
