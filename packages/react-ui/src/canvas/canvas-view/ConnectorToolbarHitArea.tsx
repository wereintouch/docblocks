import { HIT_STROKE_WIDTH } from "./canvas-hit-config";

type Point = { x: number; y: number };
type Size = { width: number; height: number };

function ConnectorToolbarHitArea({
  id,
  path,
  zoom,
  pan,
  placement,
  toolbar,
  viewport,
}: {
  id: string;
  path: string;
  zoom: number;
  pan: Point;
  placement: Point;
  toolbar: Size;
  viewport: Size;
}) {
  const left = Math.max(placement.x, -viewport.width / 2);
  const top = Math.max(placement.y, -viewport.height / 2);
  const right = Math.min(placement.x + toolbar.width, viewport.width / 2);
  const bottom = Math.min(placement.y + toolbar.height, viewport.height / 2);
  if (right <= left || bottom <= top) return null;
  return (
    <svg
      data-slot="docblocks/connector-toolbar-hit-area"
      style={{
        position: "absolute",
        zIndex: 61,
        left: `calc(50% + ${left}px)`,
        top: `calc(50% + ${top}px)`,
        width: right - left,
        height: bottom - top,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      <g transform={`translate(${pan.x - left} ${pan.y - top}) scale(${zoom})`}>
        <path
          data-connector-hit={id}
          d={path}
          stroke="transparent"
          strokeWidth={HIT_STROKE_WIDTH / zoom}
          fill="none"
          pointerEvents="stroke"
          className="cursor-pointer"
        />
      </g>
    </svg>
  );
}

export { ConnectorToolbarHitArea };
