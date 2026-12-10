/**
 * The selected line's waypoint dots (the bend points): the screen-space
 * stand over the route at any zoom (the line's own options toolbar sits
 * above them, z-60). The dot's press opens the waypoint's drag (the
 * container keeps the pointer, the release commits the point); the dot's
 * double-click stands the point's removal — the drag's pointer capture
 * retargets the double-click to the canvas container, so the removal
 * stands in the content's double-click handler (the point's element is
 * the read there).
 */
import { CONNECTOR_WAYPOINT_HIT_RADIUS_PX, CONNECTOR_WAYPOINT_RADIUS_PX, SURFACE_BG } from "./constants";

function CanvasWaypointHandles({
  connectorId,
  points,
  aboveToolbar,
  screenOf,
  onPress,
}: {
  /** The selected line's block id (the removal's / the drag's target). */
  connectorId: string;
  /** The stored points (the surface-local px; the drag's live point stands in). */
  points: { x: number; y: number }[];
  aboveToolbar: boolean;
  /** The surface-local point → the screen (the container-center relative). */
  screenOf: (point: { x: number; y: number }) => { x: number; y: number };
  /** The dot's press (the drag's open). */
  onPress: (connectorId: string, index: number, event: React.PointerEvent<SVGCircleElement>) => void;
}) {
  if (points.length === 0) return null;
  return (
    <div
      data-slot="docblocks/connector-waypoints"
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: aboveToolbar ? 62 : 50 }}
    >
      {points.map((point, index) => {
        const screen = screenOf(point);
        return (
          <svg
            key={`${index}-${point.x}-${point.y}`}
            data-connector-waypoint={index}
            data-connector-waypoint-id={connectorId}
            width={CONNECTOR_WAYPOINT_HIT_RADIUS_PX * 2}
            height={CONNECTOR_WAYPOINT_HIT_RADIUS_PX * 2}
            style={{
              position: "absolute",
              left: `calc(50% + ${screen.x}px - ${CONNECTOR_WAYPOINT_HIT_RADIUS_PX}px)`,
              top: `calc(50% + ${screen.y}px - ${CONNECTOR_WAYPOINT_HIT_RADIUS_PX}px)`,
            }}
          >
            <circle
              cx={CONNECTOR_WAYPOINT_HIT_RADIUS_PX}
              cy={CONNECTOR_WAYPOINT_HIT_RADIUS_PX}
              r={CONNECTOR_WAYPOINT_HIT_RADIUS_PX}
              fill="transparent"
              pointerEvents="all"
              className="cursor-grab"
              onPointerDown={(event) => onPress(connectorId, index, event)}
            />
            <circle
              cx={CONNECTOR_WAYPOINT_HIT_RADIUS_PX}
              cy={CONNECTOR_WAYPOINT_HIT_RADIUS_PX}
              r={CONNECTOR_WAYPOINT_RADIUS_PX}
              fill={SURFACE_BG}
              strokeWidth={1.5}
              pointerEvents="none"
              className="stroke-(--docblocks-canvas-selected-stroke)"
            />
          </svg>
        );
      })}
    </div>
  );
}

export { CanvasWaypointHandles };
