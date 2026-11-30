/** The orthogonal connector's SEGMENT session (the drawio-parity edit): a
 *  press on the line's straight run opens the session (the run re-draws live,
 *  parallel to itself in the stepped canvas-px offsets), the release commits
 *  the adjusted route as the connector's stored bends in one updateBlock —
 *  the route then stands CUSTOM (the automatic obstacle avoidance off) — or
 *  drops the bends when the route flattens back to the automatic stand. */
import type { Block, ConnectorBlock, Doc } from "docblocks-core";

import { connectorLineGeometryOf } from "../connector-line-geometry";
import { SEGMENT_DRAG_STEP_PX, routeBendsOf, simplifyRoute } from "../connector-segment";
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

/** The connector's segment-drag commands. */
function createSegmentSessions(store: CanvasViewportStore, doc: Doc) {
  const ref: { current: SegmentSession | null } = { current: null };

  /** The line's route vertices over the live stand (the stored bends or the
   *  auto route, the dragged run moved). */
  const routeOf = (session: SegmentSession): { x: number; y: number }[] | null => {
    const block = doc.getBlock(session.connectorId);
    if (block === null || block.type !== "connector") return null;
    const surface = surfaceOf(doc, session.connectorId);
    if (surface === null) return null;
    const live: CanvasSession = {
      movePreview: null,
      resizePreview: null,
      endpointDrag: null,
      endpointPreview: null,
      segmentDrag: { connectorId: session.connectorId, index: session.index, delta: session.delta },
    };
    return connectorLineGeometryOf(session.connectorId, block, surface.children, surface.blocks, live)?.points ?? null;
  };

  /** The gesture's stepping: the pointer's movement along the run's movable
   *  axis (canvas px) over the step grid. */
  const deltaOf = (session: SegmentSession, pointer: CanvasPoint, zoom: number): number => {
    const from = session.axis === "x" ? session.pointer.x : session.pointer.y;
    const to = session.axis === "x" ? pointer.x : pointer.y;
    return Math.round((to - from) / zoom / SEGMENT_DRAG_STEP_PX) * SEGMENT_DRAG_STEP_PX;
  };

  /** An anchored endpoint (the route's own stub vertex): a free point
   *  without a port stands none. */
  const anchored = (ref: { x?: number; port?: string }): boolean => ref.x === undefined || ref.port !== undefined;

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
    const route = routeOf(session);
    if (route === null) return;
    const stubEnds = {
      first: anchored((block as ConnectorBlock).attrs?.start ?? {}),
      last: anchored((block as ConnectorBlock).attrs?.end ?? {}),
    };
    // The committed bends: the drawn route's inner vertices, simplified (the
    // parallel runs aligned into one line merge into one piece).
    const bends = simplifyRoute(routeBendsOf(route, stubEnds).map(([x, y]) => ({ x, y }))).map(
      (point): [number, number] => [Number(point.x.toFixed(2)), Number(point.y.toFixed(2))]
    );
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
