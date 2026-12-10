/** The connector endpoint drag's shapes: the in-flight session, the dragged
 *  handle target, the edge snap, and the rendered preview. */
import type { CanvasPort } from "../../geometry";
import type { CanvasPoint } from "./points";

/**
 * The in-flight connector endpoint drag (one connector, one endpoint).
 * The preview point stands in the CANVAS (world) space — the space the
 * canvas view's surface children stand in (the surface's geometry stands
 * no shift: the children render at the world's origin parity); the
 * session carries the point so the release commit reads the session, not
 * the closure.
 */
interface EndpointSession {
  connectorId: string;
  surfaceId: string;
  which: "start" | "end";
  /** The press's client point (the release threshold anchor). */
  startClientX: number;
  startClientY: number;
  dragging: boolean;
  /** The last preview point (canvas px), fed by the move. */
  point: CanvasPoint;
  /** The endpoint's frozen direction (the last anchor's side — the free
   *  point commit keeps it; the re-connection to an edge takes the
   *  edge's side over it). */
  direction: CanvasPort | null;
}

/** The rendered handle drag target (the endpoint handles' / the
 *  waypoint's live preview): the line's endpoint, or one of its stored
 *  waypoints (the index over the connector's `points`). The seeded waypoint
 *  (the straight line's press-drag) stands its ROUTE index — the insertion
 *  position over the stored points, not a stored point's. */
interface EndpointDrag {
  connectorId: string;
  which: "start" | "end" | "waypoint";
  index?: number;
  /** The seeded waypoint (the line's press-drag): the live point stands a
   *  NEW waypoint at the `index`'s route position (the insert's commit). */
  seeded?: boolean;
}

/** The in-flight orthogonal SEGMENT drag (the drawio-parity move): the run's
 *  index over the line's route vertices + the stepped parallel delta. */
interface ConnectorSegmentDrag {
  connectorId: string;
  /** The route's segment index (between the vertices `index` and `index + 1`). */
  index: number;
  /** The stepped parallel offset (canvas px). */
  delta: number;
}

/** The in-flight waypoint drag (one connector, one stored waypoint). The
 *  point stands in the surface-local canvas space (the `points`' own). The
 *  seeded stand (the straight line's press-drag): the point stands NO stored
 *  waypoint yet — the release's commit inserts it at the route index; the
 *  no-drag / the sub-threshold release writes nothing. */
interface WaypointSession {
  connectorId: string;
  index: number;
  /** The press's client point (the release threshold anchor). */
  startClientX: number;
  startClientY: number;
  dragging: boolean;
  /** The last preview point (canvas px), fed by the move. */
  point: CanvasPoint;
  /** The seeded waypoint's stand (the insert's commit over the release). */
  seeded?: boolean;
}

/** The endpoint drag's edge snap (the sibling block, the side, and the
 * fractional position along it — the continuous anchor). */
interface EndpointSnap {
  blockId: string;
  port: CanvasPort;
  t: number;
}

/** The endpoint drag's live preview (the raw point + the port snap, if any). */
interface EndpointPreview {
  point: CanvasPoint;
  snap: EndpointSnap | null;
}

interface PendingStand {
  blockId?: string;
  free?: CanvasPoint;
  port?: CanvasPort;
  portT?: number;
  freePort?: CanvasPort;
  source?: string;
}

export type {
  ConnectorSegmentDrag,
  EndpointDrag,
  EndpointPreview,
  EndpointSession,
  EndpointSnap,
  PendingStand,
  WaypointSession,
};
