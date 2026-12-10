/** The connector's waypoint sessions (the bend points): the route's write
 * (the `points` attr over one updateBlock — one undo step, one wire
 * update), the waypoint's drag (the press opens the session — the line
 * re-draws live through the preview, no doc write until the release), the
 * midpoint's add, and the point's removal. The points stand in the
 * surface-local canvas space (the same space the stored ones do). */
import type { Block, Doc } from "docblocks-core";

import { endpointPointOf } from "../geometry";
import { snapPoint } from "../grid";
import { findParentSurface } from "../insert";
import { ENDPOINT_RELEASE_THRESHOLD_PX } from "./constants";
import { screenToCanvas } from "./geometry";
import type { CanvasPoint, WaypointSession } from "./models";
import type { CanvasViewportStore } from "./viewport-store";

/** Stored waypoints use the same world grid as free endpoints. */
function rounded(point: CanvasPoint): [number, number] {
  const snapped = snapPoint(point);
  return [snapped.x, snapped.y];
}

/** The connector's session commands (the route's write / the drag / the
 *  midpoint's add / the point's removal). */
function createWaypointSessions(store: CanvasViewportStore, doc: Doc) {
  const waypointRef: { current: WaypointSession | null } = { current: null };

  /** The connector's stored waypoints (the surface-local px). */
  const pointsOf = (connectorId: string): [number, number][] => {
    const block = doc.getBlock(connectorId);
    if (block === null || block.type !== "connector") return [];
    return (block.attrs?.points ?? []).map(([x, y]): [number, number] => [x, y]);
  };
  // The route's write: the waypoints over the connector's `points` (one
  // updateBlock — one undo step, one wire update); an empty route drops
  // the attr (the line re-derives from the endpoints).
  const writePoints = (connectorId: string, points: [number, number][]) => {
    const block = doc.getBlock(connectorId);
    if (block === null || block.type !== "connector") return;
    try {
      doc.transact(() => {
        if (points.length === 0) doc.removeBlockAttr(connectorId, "points");
        else doc.updateBlock(connectorId, { points });
      });
    } catch {
      // A concurrent removal of the connector: the commit drops.
    }
  };

  // The waypoint's drag session (a stored point's handle OR the straight
  // line's press-drag seed): the press opens the session (the line re-draws
  // live through the preview — pure render state, no doc write until the
  // release), the release commits the point's new position in one
  // updateBlock (the seed's commit inserts the new point at its route
  // index). The points stand in the surface-local canvas space (the same
  // space the stored ones do).
  const beginConnectorWaypoint = (
    connectorId: string,
    index: number,
    pointer: { x: number; y: number },
    startClientX: number,
    startClientY: number,
    seed?: CanvasPoint
  ) => {
    const state = store.getState();
    const block = doc.getBlock(connectorId);
    if (block === null || block.type !== "connector") return;
    if (seed === undefined) {
      const stored = pointsOf(connectorId)[index];
      if (stored === undefined) return;
      const canvas = screenToCanvas(pointer, state.zoom, state.pan);
      waypointRef.current = {
        connectorId,
        index,
        startClientX,
        startClientY,
        dragging: false,
        point: canvas,
      };
      state.setConnectorEndpoint({ connectorId, which: "waypoint", index });
      state.setConnectorEndpointPreview({ point: { x: stored[0], y: stored[1] }, snap: null });
      return;
    }
    // The seed's stand (the line's press-drag): the point stands the route's
    // own nearest point (the surface-local px — the `points`' space) and
    // belongs to NO stored index — the release's insert's commit.
    waypointRef.current = {
      connectorId,
      index,
      startClientX,
      startClientY,
      dragging: false,
      point: snapPoint(seed),
      seeded: true,
    };
    state.setConnectorEndpoint({ connectorId, which: "waypoint", index, seeded: true });
    state.setConnectorEndpointPreview({ point: snapPoint(seed), snap: null });
  };

  const moveConnectorWaypoint = (pointer: { x: number; y: number }) => {
    const session = waypointRef.current;
    if (session === null) return;
    const state = store.getState();
    session.dragging = true;
    const point = snapPoint(screenToCanvas(pointer, state.zoom, state.pan));
    session.point = point;
    state.setConnectorEndpointPreview({ point, snap: null });
  };

  const endConnectorWaypoint = (releaseClientX?: number, releaseClientY?: number) => {
    const session = waypointRef.current;
    waypointRef.current = null;
    const state = store.getState();
    state.setConnectorEndpoint(null);
    state.setConnectorEndpointPreview(null);
    if (session === null || !session.dragging) return;
    // The release threshold (the move / resize sessions' contract): a
    // sub-threshold press-release commits nothing.
    if (
      releaseClientX !== undefined &&
      releaseClientY !== undefined &&
      Math.hypot(releaseClientX - session.startClientX, releaseClientY - session.startClientY) <
        ENDPOINT_RELEASE_THRESHOLD_PX
    ) {
      return;
    }
    const points = pointsOf(session.connectorId);
    if (session.seeded) {
      // The seed's commit (the line's press-drag): the insert at the route's
      // index in the one write (the no-drag stand's no-op above keeps the
      // plain click's no-write).
      points.splice(session.index, 0, rounded(session.point));
      writePoints(session.connectorId, points);
      return;
    }
    if (points[session.index] === undefined) return;
    const next = rounded(session.point);
    if (points[session.index]![0] === next[0] && points[session.index]![1] === next[1]) return;
    points[session.index] = next;
    writePoints(session.connectorId, points);
  };

  const cancelConnectorWaypoint = () => {
    waypointRef.current = null;
    const state = store.getState();
    state.setConnectorEndpoint(null);
    state.setConnectorEndpointPreview(null);
  };

  /**
   * Adds a waypoint at the ROUTE's middle segment's midpoint: the polyline
   * through the resolved endpoints and the stored waypoints (the geometry's
   * own route), the longest-middle segment's middle point (the odd count
   * stands the exact middle, the even count the later's one). The new point
   * lands between that segment's ends (the route's order).
   */
  const addConnectorWaypoint = (connectorId: string) => {
    const block = doc.getBlock(connectorId);
    if (block === null || block.type !== "connector" || block.attrs === undefined) return;
    const surfaceId = findParentSurface(doc, connectorId);
    if (surfaceId === null) return;
    const children = doc.getChildren(surfaceId);
    const blocks: Record<string, Block> = {};
    for (const childId of children) {
      const child = doc.getBlock(childId);
      if (child !== null) blocks[childId] = child;
    }
    const attrs = block.attrs;
    const start = endpointPointOf(attrs.start, children, blocks, { x: 0, y: 0 });
    const end = start !== null ? endpointPointOf(attrs.end, children, blocks, { x: start.x, y: start.y }) : null;
    if (start === null || end === null) return;
    const points = pointsOf(connectorId);
    const route: CanvasPoint[] = [
      { x: start.x, y: start.y },
      ...points.map(([x, y]) => ({ x, y })),
      { x: end.x, y: end.y },
    ];
    const segment = Math.floor((route.length - 1) / 2);
    const from = route[segment];
    const to = route[segment + 1];
    if (from === undefined || to === undefined) return;
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    points.splice(segment, 0, rounded(middle));
    writePoints(connectorId, points);
  };

  const removeConnectorWaypoint = (connectorId: string, index: number) => {
    const points = pointsOf(connectorId);
    if (points[index] === undefined) return;
    points.splice(index, 1);
    writePoints(connectorId, points);
  };
  return {
    beginConnectorWaypoint,
    moveConnectorWaypoint,
    endConnectorWaypoint,
    cancelConnectorWaypoint,
    addConnectorWaypoint,
    removeConnectorWaypoint,
  };
}

export { createWaypointSessions };
