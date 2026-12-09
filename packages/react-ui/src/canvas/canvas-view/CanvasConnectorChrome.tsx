/**
 * The selected line's canvas chrome: the options toolbar over the route's
 * midpoint, the two endpoint handles, and the waypoint dots (the bend
 * points). The whole group stands in the screen space over the world (the
 * handles keep their on-screen size at any zoom) and only over a selected
 * line. The handles' presses open the session's drags (the container keeps
 * the pointer; the release commits in one updateBlock).
 */
import type { PointerEvent as ReactPointerEvent } from "react";

import type { Block, BlockId } from "docblocks-core";

import { ConnectorToolbar, canvasToScreen, connectorWaypointPoints } from "../../canvas";
import type { CanvasViewportState } from "../viewport";
import { CanvasWaypointHandles } from "./CanvasWaypointHandles";
import { CONNECTOR_HANDLE_HIT_RADIUS_PX, CONNECTOR_HANDLE_RADIUS_PX, SURFACE_BG, TOOLBAR_OFFSET_PX } from "./constants";

type ConnectorTarget = {
  id: BlockId;
  childIds: readonly BlockId[];
  mid: { x: number; y: number };
  variant: "straight" | "orthogonal" | "curved" | undefined;
  strokeColor: string | undefined;
  strokeWidth: number | undefined;
  strokeStyle: "solid" | "dash" | "dot" | undefined;
  arrowHead: "none" | "arrow" | "circle" | undefined;
  arrowStart: "none" | "arrow" | "circle" | undefined;
  zStand: { position: number; count: number } | null;
};

function CanvasConnectorChrome({
  viewport,
  blocks,
  target,
  handles,
  onEndpointPress,
  onWaypointPress,
  onAddWaypoint,
}: {
  viewport: CanvasViewportState;
  blocks: Record<BlockId, Block>;
  target: ConnectorTarget;
  /** The line's endpoint points (surface-local); absent over the unresolved stand. */
  handles: { start: { x: number; y: number }; end: { x: number; y: number } } | null;
  /** The endpoint handle's press (the drag's open). */
  onEndpointPress: (which: "start" | "end", event: ReactPointerEvent<SVGCircleElement>) => void;
  /** The waypoint dot's press (the drag's open). */
  onWaypointPress: (connectorId: BlockId, index: number, event: ReactPointerEvent<SVGCircleElement>) => void;
  /** The add-bend-point action (the toolbar's button). */
  onAddWaypoint: () => void;
}) {
  const mid = canvasToScreen(target.mid, viewport.zoom, viewport.pan);
  // The stored waypoints stand the STRAIGHT line only (the orthogonal route's
  // runs stand the segment drag; the curved line carries none). The in-flight
  // drag stands the live point — the dot follows the handle.
  const line = blocks[target.id];
  const straight = line?.type !== "connector" || (line.attrs?.variant ?? "straight") === "straight";
  const waypointPoints = straight
    ? connectorWaypointPoints(
        line,
        {
          movePreview: viewport.movePreview,
          resizePreview: viewport.resizePreview,
          endpointDrag: viewport.connectorEndpoint,
          endpointPreview: viewport.connectorEndpointPreview,
        },
        target.id,
        target.childIds
      )
    : [];
  const screenOf = (point: { x: number; y: number }) => canvasToScreen(point, viewport.zoom, viewport.pan);
  return (
    <>
      <ConnectorToolbar
        id={target.id}
        variant={target.variant}
        strokeColor={target.strokeColor}
        strokeWidth={target.strokeWidth}
        strokeStyle={target.strokeStyle}
        arrowHead={target.arrowHead}
        arrowStart={target.arrowStart}
        zStand={target.zStand}
        onAddWaypoint={onAddWaypoint}
        style={{
          left: `calc(50% + ${mid.x}px)`,
          top: `calc(50% + ${mid.y - TOOLBAR_OFFSET_PX}px)`,
        }}
      />
      {handles !== null && (
        // The endpoint handles: the line's OWN options toolbar stands above
        // them (the topmost chrome, z-60) — in the overlap zone the menu
        // wins (the port stands hidden and non-interactive there), and the
        // port keeps its stand where the menu does not cover it. The
        // invisible wider hit circle stands the pointerdown; the visible
        // circle stands the selection's cyan.
        <div data-slot="docblocks/connector-handles" className="pointer-events-none absolute inset-0 z-50">
          {(["start", "end"] as const).map((which) => {
            const point = screenOf(handles[which]);
            return (
              <svg
                key={which}
                data-connector-endpoint={which}
                data-connector-endpoint-id={target.id}
                width={CONNECTOR_HANDLE_HIT_RADIUS_PX * 2}
                height={CONNECTOR_HANDLE_HIT_RADIUS_PX * 2}
                style={{
                  position: "absolute",
                  left: `calc(50% + ${point.x}px - ${CONNECTOR_HANDLE_HIT_RADIUS_PX}px)`,
                  top: `calc(50% + ${point.y}px - ${CONNECTOR_HANDLE_HIT_RADIUS_PX}px)`,
                }}
              >
                <circle
                  cx={CONNECTOR_HANDLE_HIT_RADIUS_PX}
                  cy={CONNECTOR_HANDLE_HIT_RADIUS_PX}
                  r={CONNECTOR_HANDLE_HIT_RADIUS_PX}
                  fill="transparent"
                  pointerEvents="all"
                  className="cursor-grab"
                  onPointerDown={(event) => onEndpointPress(which, event)}
                />
                <circle
                  cx={CONNECTOR_HANDLE_HIT_RADIUS_PX}
                  cy={CONNECTOR_HANDLE_HIT_RADIUS_PX}
                  r={CONNECTOR_HANDLE_RADIUS_PX}
                  fill={SURFACE_BG}
                  strokeWidth={1.5}
                  pointerEvents="none"
                  className="stroke-(--docblocks-canvas-selected-stroke)"
                />
              </svg>
            );
          })}
        </div>
      )}
      <CanvasWaypointHandles
        connectorId={target.id}
        points={waypointPoints}
        screenOf={screenOf}
        onPress={onWaypointPress}
      />
    </>
  );
}

export { CanvasConnectorChrome };
