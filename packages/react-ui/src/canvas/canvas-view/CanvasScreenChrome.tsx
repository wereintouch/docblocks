/** The canvas's screen-space chrome: the overlays painted over the world
 * (the pan / zoom's transform stands OFF — the chrome keeps its on-screen
 * size at any zoom): the multi-selection's summary rectangle, the marquee,
 * the move's drop indicators, the selection's eight handles, the
 * single-selection's toolbars (the connector's type toolbar + the
 * endpoint's handles, the shape's color toolbar, the canvas-text's text
 * toolbar), the zoom's controls, and the bottom dock (the read-only's
 * stand keeps the zoom's gestures, the placement's tools stand off). The
 * world-space previews (the place / the connector's pending / the pen's
 * stroke, the ghost) stand inside the world — CanvasOverlays. */
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import type { Block, BlockId, Selection } from "docblocks-core";

import { CanvasDock, CanvasTextToolbar, ShapeToolbar, ZOrderToolbar, canvasToScreen } from "../../canvas";
import { cn } from "../../shared/ui/cn";
import type { CanvasViewportState } from "../viewport";
import { CanvasConnectorChrome } from "./CanvasConnectorChrome";
import { CanvasCycleIndicator } from "./CanvasCycleIndicator";
import { CanvasSelectionOverlay } from "./CanvasSelectionOverlay";
import { CanvasTitleChips } from "./CanvasTitleChips";
import { CanvasToolbarAnchor } from "./CanvasToolbarAnchor";
import { ZoomControls } from "./ZoomControls";
import { RESIZE_HANDLE_POSITIONS } from "./constants";
import type { useCanvasTargets } from "./use-canvas-targets";

type Targets = Pick<
  ReturnType<typeof useCanvasTargets>,
  | "multiSelectionBox"
  | "handleTarget"
  | "displayBox"
  | "connectorToolbarTarget"
  | "selectedConnectorHandles"
  | "shapeToolbarTarget"
  | "textToolbarTarget"
  | "arrangeToolbarTarget"
>;

function CanvasScreenChrome({
  worldSnap,
  containerSize,
  viewport,
  blocks,
  surfaces,
  culling,
  selection,
  viewMode,
  panActive,
  targets,
  onChipPress,
  onChipDoubleClick,
  beginEndpointDrag,
  beginWaypointDrag,
  addConnectorWaypoint,
  onResetZoom,
  onFit,
}: {
  /** The canvas container's measured size (screen px; zero over the unmeasured stand). */
  containerSize: { width: number; height: number };
  worldSnap: { x: number; y: number };
  viewport: CanvasViewportState;
  blocks: Record<BlockId, Block>;
  surfaces: { id: BlockId; children: BlockId[] }[];
  culling: Set<BlockId> | null;
  selection: Selection | null;
  viewMode: boolean;
  panActive: boolean;
  targets: Targets;
  onChipPress: (id: BlockId, event: ReactPointerEvent<HTMLDivElement>) => void;
  onChipDoubleClick: (id: BlockId, event: ReactMouseEvent<HTMLDivElement>) => void;
  /** The endpoint handle's drag (the container keeps the pointer; the release commits). */
  beginEndpointDrag: (id: BlockId, which: "start" | "end", pointerId: number, clientX: number, clientY: number) => void;
  /** The waypoint dot's drag (the container keeps the pointer; the release commits). */
  beginWaypointDrag: (id: BlockId, index: number, pointerId: number, clientX: number, clientY: number) => void;
  /** The line's add-bend-point action (one updateBlock). */
  addConnectorWaypoint: (id: BlockId) => void;
  onResetZoom: () => void;
  onFit: () => void;
}) {
  const {
    multiSelectionBox,
    handleTarget,
    displayBox,
    connectorToolbarTarget,
    selectedConnectorHandles,
    shapeToolbarTarget,
    textToolbarTarget,
    arrangeToolbarTarget,
  } = targets;
  // The box's own edges over the canvas's center (screen px): the floating
  // toolbars' placement's inputs (`CanvasToolbarAnchor`).
  const boxTop = (box: { x: number; y: number; h: number }) =>
    canvasToScreen({ x: box.x, y: box.y }, viewport.zoom, viewport.pan).y - (box.h / 2) * viewport.zoom;
  const boxBottom = (box: { x: number; y: number; h: number }) =>
    canvasToScreen({ x: box.x, y: box.y }, viewport.zoom, viewport.pan).y + (box.h / 2) * viewport.zoom;
  // The connector chrome's handlers: the handle drags bind the selected
  // line (the press stands off the canvas sessions and the text selection).
  const connectorId = connectorToolbarTarget?.id ?? null;
  const onEndpointPress = (which: "start" | "end", event: ReactPointerEvent<SVGCircleElement>) => {
    if (connectorId === null) return;
    event.stopPropagation();
    event.preventDefault();
    beginEndpointDrag(connectorId, which, event.pointerId, event.clientX, event.clientY);
  };
  const onWaypointPress = (id: BlockId, index: number, event: ReactPointerEvent<SVGCircleElement>) => {
    event.stopPropagation();
    event.preventDefault();
    beginWaypointDrag(id, index, event.pointerId, event.clientX, event.clientY);
  };
  const onAddWaypoint = () => {
    if (connectorId === null) return;
    addConnectorWaypoint(connectorId);
  };
  const boxCenterX = (box: { x: number; y: number }) =>
    canvasToScreen({ x: box.x, y: box.y }, viewport.zoom, viewport.pan).x;
  return (
    <>
      {!viewMode && !panActive && (
        <>
          <CanvasSelectionOverlay
            viewport={viewport}
            blocks={blocks}
            multiSelectionBox={multiSelectionBox}
            worldSnap={worldSnap}
          />
          {handleTarget !== null &&
            viewport.activeTool === null &&
            viewport.movePreview === null &&
            displayBox !== null && (
              // The selection's handles (the eight box handles):
              // screen-space, over the world (they keep their on-screen size
              // at any zoom). Hidden while a move preview is in flight (the
              // box is stale then).
              <div
                data-slot="docblocks/canvas-handles"
                className="pointer-events-none absolute z-40"
                style={{
                  left: `calc(50% + ${canvasToScreen({ x: displayBox.x, y: displayBox.y }, viewport.zoom, viewport.pan).x}px)`,
                  top: `calc(50% + ${canvasToScreen({ x: displayBox.x, y: displayBox.y }, viewport.zoom, viewport.pan).y}px)`,
                  width: displayBox.w * viewport.zoom,
                  height: displayBox.h * viewport.zoom,
                  transform: `translate(-50%, -50%) translate(${worldSnap.x}px, ${worldSnap.y}px)`,
                }}
              >
                {RESIZE_HANDLE_POSITIONS.map(({ handle: handleId, className, style }) => (
                  <div
                    key={handleId}
                    data-slot="docblocks/canvas-handle"
                    data-handle={handleId}
                    className={cn(
                      "pointer-events-auto absolute size-2 rounded-full",
                      `
                        border border-(--docblocks-formatbar-border-color)
                        bg-(--docblocks-canvas-selection-border-color)
                      `,
                      className
                    )}
                    style={style}
                  />
                ))}
              </div>
            )}
          {connectorToolbarTarget !== null && (
            // The connector's chrome (the type toolbar over the line's midpoint,
            // the endpoint handles, the waypoint dots).
            <CanvasConnectorChrome
              worldSnap={worldSnap}
              viewport={viewport}
              blocks={blocks}
              target={connectorToolbarTarget}
              handles={selectedConnectorHandles}
              onEndpointPress={onEndpointPress}
              onWaypointPress={onWaypointPress}
              onAddWaypoint={onAddWaypoint}
            />
          )}
          {shapeToolbarTarget !== null && displayBox !== null && (
            // The shape's color toolbar (the single `shape` selection): the
            // fill/stroke sections above the box top edge. Hidden for the
            // non-shape blocks, the multi selection, an active tool, and the
            // in-flight sessions (the box is stale then).
            <CanvasToolbarAnchor
              centerX={boxCenterX(displayBox)}
              boxTop={boxTop(displayBox)}
              boxBottom={boxBottom(displayBox)}
              container={containerSize}
            >
              <ShapeToolbar
                id={shapeToolbarTarget.id}
                fill={shapeToolbarTarget.fill}
                stroke={shapeToolbarTarget.stroke}
                strokeWidth={shapeToolbarTarget.strokeWidth}
                strokeStyle={shapeToolbarTarget.strokeStyle}
                variant={shapeToolbarTarget.variant}
                text={shapeToolbarTarget.text}
                fontSize={shapeToolbarTarget.fontSize}
                fontFamily={shapeToolbarTarget.fontFamily}
                textColor={shapeToolbarTarget.textColor}
                textStyle={shapeToolbarTarget.textStyle}
                textAlign={shapeToolbarTarget.textAlign}
                zStand={shapeToolbarTarget.zStand}
              />
            </CanvasToolbarAnchor>
          )}
          {textToolbarTarget !== null && displayBox !== null && (
            // The canvas-text's text toolbar (the single `canvas-text`
            // selection): the text controls + the z-order menu above the box
            // top edge (the shape toolbar's position's stand). Hidden for the
            // non-text blocks, the multi selection, an active tool, and the
            // in-flight sessions (the box is stale then).
            <CanvasToolbarAnchor
              centerX={boxCenterX(displayBox)}
              boxTop={boxTop(displayBox)}
              boxBottom={boxBottom(displayBox)}
              container={containerSize}
            >
              <CanvasTextToolbar
                id={textToolbarTarget.id}
                fontFamily={textToolbarTarget.fontFamily}
                textColor={textToolbarTarget.textColor}
                textStyle={textToolbarTarget.textStyle}
                fontSize={textToolbarTarget.fontSize}
                textAlign={textToolbarTarget.textAlign}
                zStand={textToolbarTarget.zStand}
              />
            </CanvasToolbarAnchor>
          )}
          {arrangeToolbarTarget !== null && displayBox !== null && (
            // The container's z-order toolbar (the single `group` / `frame`
            // selection): the unified's arrange's stand over the shapes (the
            // same position over the box's top edge; the menu is the bar's
            // whole content).
            <CanvasToolbarAnchor
              centerX={boxCenterX(displayBox)}
              boxTop={boxTop(displayBox)}
              boxBottom={boxBottom(displayBox)}
              container={containerSize}
            >
              <ZOrderToolbar
                id={arrangeToolbarTarget.id}
                kind={arrangeToolbarTarget.kind}
                zStand={arrangeToolbarTarget.zStand}
              />
            </CanvasToolbarAnchor>
          )}
        </>
      )}
      <ZoomControls zoom={viewport.zoom} onStep={viewport.stepZoom} onReset={onResetZoom} onFit={onFit} />
      {!viewMode && <CanvasCycleIndicator />}
      <CanvasTitleChips
        surfaces={surfaces}
        blocks={blocks}
        visibleIds={culling}
        selection={selection}
        viewport={viewport}
        viewMode={viewMode}
        panActive={panActive}
        onChipPress={onChipPress}
        onChipDoubleClick={onChipDoubleClick}
      />
      {/* The read-only stand (view / published): the dock's placement's
        tools' stand is off — the view's gestures keep (the wheel's
        zoom / pan, the zoom's controls' fit / step / reset). */}
      {viewMode ? null : <CanvasDock viewport={viewport} />}
    </>
  );
}

export { CanvasScreenChrome };
