/** The canvas's surface assembly: the container (the pointer / key
 * sessions' host, the focus's park, the dot grid over the pan / zoom) and
 * the world (the pan / zoom's transform: the page miniature, the surfaces,
 * the connector's label chips, the label's inline edit, the world-space
 * previews) + the screen-space chrome over the world (the marquee, the
 * handles, the toolbars, the dock). The body (CanvasView) stands the
 * session's hooks + the target's reads; this component is the paint. */
import { useTranslation } from "react-i18next";

import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";

import type { Block, BlockId, Selection } from "docblocks-core";

import { BlockGroups } from "../../blocks/BlockView";
import { useDevicePixelRatio } from "../../shared/hooks/use-device-pixel-ratio";
import { BlockContext } from "../../shared/providers/block-context";
import type { BlockContextValue } from "../../shared/providers/block-context";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import { cn } from "../../shared/ui/cn";
import { DOT_GRID_STEP_PX } from "../geometry";
import type { CanvasViewportState, CanvasViewportStore } from "../viewport";
import { CanvasOverlays } from "./CanvasOverlays";
import { CanvasScreenChrome } from "./CanvasScreenChrome";
import { ConnectorLabelChips } from "./ConnectorLabelChips";
import { ConnectorLabelEdit } from "./ConnectorLabelEdit";
import { SurfaceLayer } from "./SurfaceLayer";
import { CANVAS_SELECTION_OUTLINE } from "./constants";
import type { useCanvasTargets } from "./use-canvas-targets";
import { worldSnapOf } from "./world-snap";

type Targets = Pick<
  ReturnType<typeof useCanvasTargets>,
  | "handleTarget"
  | "displayBox"
  | "multiSelectionBox"
  | "shapeToolbarTarget"
  | "textToolbarTarget"
  | "arrangeToolbarTarget"
  | "connectorToolbarTarget"
  | "connectorLabelTarget"
  | "selectedConnectorHandles"
  | "previewFrom"
  | "previewSnap"
  | "previewEnd"
  | "hoverSnapPoint"
>;

function CanvasSurface({
  containerRef,
  containerSize,
  cursor,
  viewport,
  handlers,
  pageContext,
  pageChildren,
  pageCardSelected,
  pageCardDisplayStyle,
  surfaces,
  culling,
  storeSelection,
  blocks,
  viewMode,
  targets,
  beginEndpointDrag,
  beginWaypointDrag,
  addConnectorWaypoint,
  onResetZoom,
  onFit,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  /** The canvas container's measured size (screen px; zero over the unmeasured stand). */
  containerSize: { width: number; height: number };
  cursor: string;
  viewport: CanvasViewportState & { store: CanvasViewportStore };
  handlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
    onMouseDown: (event: ReactMouseEvent<HTMLDivElement>) => void;
    onDoubleClick: (event: ReactMouseEvent<HTMLDivElement>) => void;
    onChipPress: (id: BlockId, event: ReactPointerEvent<HTMLDivElement>) => void;
    onChipDoubleClick: (id: BlockId, event: ReactMouseEvent<HTMLDivElement>) => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
    onKeyUp: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  };
  pageContext: BlockContextValue;
  pageChildren: BlockId[];
  pageCardSelected: boolean;
  pageCardDisplayStyle: CSSProperties;
  surfaces: { id: BlockId; children: BlockId[] }[];
  culling: Set<BlockId> | null;
  storeSelection: Selection | null;
  blocks: Record<BlockId, Block>;
  viewMode: boolean;
  targets: Targets;
  beginEndpointDrag: (id: BlockId, which: "start" | "end", pointerId: number, clientX: number, clientY: number) => void;
  /** The waypoint dot's drag (the container keeps the pointer, the release commits). */
  beginWaypointDrag: (id: BlockId, index: number, pointerId: number, clientX: number, clientY: number) => void;
  /** The line's add-bend-point action (one updateBlock). */
  addConnectorWaypoint: (id: BlockId) => void;
  onResetZoom: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation("canvas");
  // The world's device-pixel snap (the container's centre over the display's
  // ratio) and the viewport's culling keep their reads here: the surface's
  // own re-render stands over the zoom / pan only.
  const devicePixelRatio = useDevicePixelRatio();
  const worldSnap = worldSnapOf(viewport.pan, containerSize, devicePixelRatio);
  const {
    handleTarget,
    displayBox,
    multiSelectionBox,
    shapeToolbarTarget,
    textToolbarTarget,
    arrangeToolbarTarget,
    connectorToolbarTarget,
    connectorLabelTarget,
    selectedConnectorHandles,
    previewFrom,
    previewSnap,
    previewEnd,
    hoverSnapPoint,
  } = targets;
  // The viewport's culling (the off-viewport items' stand — no DOM of
  // their own) stands the SurfaceLayer's `visibleIds` (the rendered
  // wrappers' stand only): the SurfaceLayer's siblings' context keeps the
  // surface's FULL children — the connector's endpoint's resolution stands
  // the off-viewport blocks (the line's drop over the culled endpoint's
  // regression's fix). `null` = no cull (the unknown container size's
  // stand).
  return (
    <div
      data-slot="docblocks/canvas-view"
      ref={containerRef}
      tabIndex={0}
      role="application"
      aria-label={t("view.label")}
      className={cn(
        `
          relative h-(--docblocks-canvas-view-height) overflow-hidden bg-(--docblocks-canvas-background)
          bg-[radial-gradient(circle,var(--docblocks-canvas-view-dot)_1px,transparent_1px)]
          focus:outline-none
          focus-visible:outline-none
        `,
        cursor
      )}
      style={{
        // The dot grid follows the pan/zoom (the background position is the
        // container center offset by the pan, the cell is the grid step
        // scaled by the zoom).
        backgroundPosition: `calc(50% + ${viewport.pan.x}px) calc(50% + ${viewport.pan.y}px)`,
        backgroundSize: `${DOT_GRID_STEP_PX * viewport.zoom}px ${DOT_GRID_STEP_PX * viewport.zoom}px`,
      }}
      onPointerDown={handlers.onPointerDown}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onLostPointerCapture={handlers.onLostPointerCapture}
      onMouseDown={handlers.onMouseDown}
      onDoubleClick={handlers.onDoubleClick}
      onKeyDown={handlers.onKeyDown}
      onKeyUp={handlers.onKeyUp}
    >
      <div
        data-slot="docblocks/canvas-world"
        className={cn(
          "absolute inset-0",
          // The native text selection (the connector's label chip / the
          // shape's text / the canvas's text) stands no canvas drag
          // session: a drag over the world's text stands no selection
          // (the user-select is none over the world while a move / resize
          // / rotate / endpoint / segment session is live). The text-EDIT
          // sessions (the shape's / the connector's label's inline edit)
          // are not drag sessions — the user-select stands there (the edit
          // contract allows the selection).
          (viewport.moveSession ||
            viewport.resizeSession ||
            viewport.connectorEndpoint !== null ||
            viewport.connectorSegment !== null) &&
            "select-none"
        )}
        style={
          {
            // The zoom's layout stand (the CSS's `zoom` over the transform's
            // scale): the world's content lays out at the zoomed LAYOUT size,
            // so no raster is scaled over the zoom's ticks (the WebKit's
            // transform-scaled layer's blurry-raster's stand — the Safari's
            // crisp's parity with the Blink's). The zoom's inset-0's auto
            // width stands the container's size over the zoom (the local's
            // space's shrink), so the 50%'s anchor stands the zoomed's W/2 —
            // the center's anchor's parity over the transform's origin-
            // center's stand (the screen-to-world's math stands unchanged,
            // the world's space stands the same). The translate stands in
            // the zoomed's local space (the zoom scales the element's
            // transform's offsets), so the pan's read stands over the zoom.
            transform: `translate(${(viewport.pan.x + worldSnap.x) / viewport.zoom}px, ${
              (viewport.pan.y + worldSnap.y) / viewport.zoom
            }px)`,
            zoom: viewport.zoom,
            // The inverse zoom (the min-screen stroke's stand — the 1/zoom's
            // compensation over the world-space strokes: the line / the
            // shape's border's `max()` reads it natively, the no per-item
            // re-render's stand). The cast: the CSSProperties' type stands
            // no `--*` keys.
            "--docblocks-canvas-inv-zoom": 1 / viewport.zoom,
          } as CSSProperties
        }
      >
        <ScrollArea
          data-slot="docblocks/page-card"
          style={pageCardDisplayStyle}
          className={cn(
            `
              box-border rounded-(--docblocks-radius) bg-(--docblocks-page-card-background)
              p-(--docblocks-page-card-padding) shadow-(--docblocks-page-card-shadow)
            `,
            pageCardSelected && CANVAS_SELECTION_OUTLINE
          )}
        >
          <BlockContext.Provider value={pageContext}>
            <BlockGroups ids={pageChildren} />
          </BlockContext.Provider>
        </ScrollArea>
        {surfaces.map(({ id, children }) => (
          <SurfaceLayer
            key={id}
            id={id}
            children={children}
            visibleIds={culling}
            pendingConnector={viewport.pendingConnector}
          />
        ))}
        {/* The connector label chips (the shared chip's display stand):
          every labeled connector's midpoint — the opaque theme
          background over the line's own frame (the chip stands always,
          not only in the edit). The chips stand over the FULL children
          (the mid's structural's stand — the culling's thinning must not
          drop the mid's read). The
          editing one stands off (its edit chip stands it). */}
        {surfaces.map(({ id, children }) => (
          <ConnectorLabelChips
            key={`label-chips-${id}`}
            children={children}
            selectedIds={storeSelection?.kind === "blocks" ? storeSelection.ids : undefined}
            skipId={viewport.connectorLabelEditing}
          />
        ))}
        {connectorLabelTarget !== null && (
          // The label's inline edit: the
          // input at the line's midpoint (the world's space, so it
          // scales with the zoom — the line's parity). The world stands
          // it over the surface's layers (the line's text stands off
          // while the edit stands the draft).
          <ConnectorLabelEdit
            id={connectorLabelTarget.id}
            mid={connectorLabelTarget.mid}
            stroke={connectorLabelTarget.stroke}
            width={connectorLabelTarget.width}
            lineStyle={connectorLabelTarget.lineStyle}
            label={connectorLabelTarget.label}
            onClose={() => viewport.setConnectorLabelEditing(null)}
          />
        )}
        <CanvasOverlays
          viewport={viewport}
          previewFrom={previewFrom}
          previewEnd={previewEnd}
          previewSnap={previewSnap}
          hoverSnapPoint={hoverSnapPoint}
        />
      </div>
      <CanvasScreenChrome
        containerSize={containerSize}
        viewport={viewport}
        blocks={blocks}
        surfaces={surfaces}
        culling={culling}
        selection={storeSelection}
        viewMode={viewMode}
        onChipPress={handlers.onChipPress}
        onChipDoubleClick={handlers.onChipDoubleClick}
        targets={{
          multiSelectionBox,
          handleTarget,
          displayBox,
          connectorToolbarTarget,
          selectedConnectorHandles,
          shapeToolbarTarget,
          textToolbarTarget,
          arrangeToolbarTarget,
        }}
        beginEndpointDrag={beginEndpointDrag}
        beginWaypointDrag={beginWaypointDrag}
        addConnectorWaypoint={addConnectorWaypoint}
        onResetZoom={onResetZoom}
        onFit={onFit}
      />
    </div>
  );
}

export { CanvasSurface };
