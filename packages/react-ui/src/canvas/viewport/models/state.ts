/** The canvas viewport's view state and the placement commands over the doc
 *  (the hook's returned surface). */
import type { Box, CanvasPort } from "../../geometry";
import type { CycleIndicator, CycleSession } from "./cycle";
import type { ConnectorSegmentDrag, EndpointDrag, EndpointPreview, EndpointSnap } from "./endpoint";
import type { CanvasPoint, PenStroke, ResizeHandle, ScreenPoint, ScreenRect } from "./points";
import type { DropIndicator, MarqueeState, MovePreview, PlacePreview } from "./sessions";
import type { CanvasMode, CanvasTool } from "./tools";

/**
 * The canvas viewport's view state (zoom / pan / the pointer mode / the
 * active placement tool / the pending connector endpoint / the in-flight
 * marquee and pen stroke) and the placement commands over the doc. Pure
 * view state per editor instance — like the selection it stands outside
 * the doc and the awareness, and it resets on the canvas view's unmount
 * (the view-mode switch).
 */
interface CanvasViewportState {
  zoom: number;
  pan: ScreenPoint;
  mode: CanvasMode;
  activeTool: CanvasTool | null;
  /** The connector's first endpoint (the block id), between the two picks. */
  pendingConnector: string | null;
  /** The connector's first endpoint as a FREE point (world canvas px, the
   * empty-canvas press); null when the stand is a block or no pick stands. */
  pendingFree: CanvasPoint | null;
  /** The pending block stand's port (the press's edge snap over the port's
   * stick disk — the legacy port ref, the portT's 0.5 absent); null over
   * the plain block ref (the auto anchor) and over the free stand. */
  pendingPort: CanvasPort | null;
  /** The free stand's frozen direction (the snapped side); null when the
   * stand stands no
   * direction (the empty-canvas press). */
  pendingFreePort: CanvasPort | null;
  /** The press's source block (the stand's self-pair guard — a second
   * press / release over the stand's own block cancels, not commits);
   * null over the empty-canvas stand. */
  pendingSource: string | null;
  marquee: MarqueeState | null;
  /** The in-flight pen stroke (canvas space), between the pointer down/up. */
  penPoints: CanvasPoint[];
  /** The rendered move preview (null outside an in-flight drag). */
  movePreview: MovePreview | null;
  /** The move session's open state (the press to the release — the
   * pre-threshold window the preview does not reach). */
  moveSession: boolean;
  /** The in-flight move's drop indicators (the green / red stand); null
   * outside a drag or when no drop stands. */
  dropIndicators: DropIndicator[] | null;
  /** The rendered resize preview (null outside an in-flight drag). */
  resizePreview: { id: string; box: Box } | null;
  /** The resize session's open state (the press to the release). */
  resizeSession: boolean;
  /** The in-flight shape placement's preview (canvas coords, the center anchor); null outside a drag. */
  placePreview: PlacePreview | null;
  /** The pending ghost text block (the double-click's empty-canvas entry): the world's point (the top-left anchor); null outside a ghost. */
  pendingText: CanvasPoint | null;
  /** Sets the pending ghost point (the world's top-left anchor); null closes the ghost. */
  setPendingText: (point: CanvasPoint | null) => void;
  /** The connector's pending preview (the cursor's point + the end's edge
   * snap — the endpoint drag's parity); null outside a pick. */
  connectorPreview: EndpointPreview | null;
  /** The connector tool's hover snap (before the stand): the nearest edge
   * within the snap radius over any surface — the circle + the connect
   * badge stand the press's stand point; null when no edge stands, a
   * stand stands, or the tool is off. */
  connectorHoverSnap: EndpointSnap | null;
  /** The in-flight connector endpoint drag (the handles' target); null outside a drag. */
  connectorEndpoint: EndpointDrag | null;
  /** The endpoint drag's live preview (the point + the port snap); null outside a drag. */
  connectorEndpointPreview: EndpointPreview | null;
  /** The in-flight orthogonal segment drag (the run's parallel move); null outside a drag. */
  connectorSegment: ConnectorSegmentDrag | null;
  /** The shape in the inline text edit (the double-click's target); null outside an edit. */
  shapeTextEditing: string | null;
  /** The canvas-text in the edit session (the double-click's target / the
   * ghost's commit): the inner is contentEditable ONLY while the session
   * stands (the press's contract — the single click stands the selection,
   * no caret; the browser's stray focus over the inert inner stands no
   * more). Null outside an edit. */
  canvasTextEditing: string | null;
  /** The connector in the label's inline edit (the line's double-click); null outside an edit. */
  connectorLabelEditing: string | null;
  /** The canvas items' keyboard focus (the container focus's arrows move
   * it over the selection's absence; the Enter selects it). View state —
   * not the doc's data, not the selection. */
  kbFocusId: string | null;
  /** The drill-down's session (the Alt press / the plain repeat click over
   *  the same spot); null outside it. */
  cycle: CycleSession | null;
  /** The drill-down's transient `i / N` indicator; null outside its fade. */
  cycleIndicator: CycleIndicator | null;
  /** Sets the drill-down's session (null drops it — the camera's / the
   *  tool's / the drag's stands drop it). */
  setCycle: (cycle: CycleSession | null) => void;
  /** Stands the `i / N` indicator (null hides it). */
  setCycleIndicator: (indicator: CycleIndicator | null) => void;
  /** Opens / closes the shape's inline text edit (the double-click, the
   * toolbar's add-text button, the edit's blur / Escape close). */
  setShapeTextEditing: (id: string | null) => void;
  /** Opens / closes the canvas-text's edit session (the double-click, the
   * ghost's commit; the inner's blur and the block's removal close it). */
  setCanvasTextEditing: (id: string | null) => void;
  /** Opens / closes the connector's label inline edit (the line's
   * double-click; the edit's blur / Escape close). */
  setConnectorLabelEditing: (id: string | null) => void;
  setZoom: (zoom: number) => void;
  stepZoom: (direction: 1 | -1) => void;
  /** The zoom step at the screen point (the wheel): the point under the
   * cursor stays fixed (the pan compensates the zoom change). */
  zoomAt: (point: ScreenPoint, direction: 1 | -1) => void;
  /** The pinch's continuous zoom at the screen point (the wheel's
   * ctrl/cmd): the zoom scales by the delta (the smooth stand, no step
   * threshold), the point under the cursor stays fixed. */
  pinchAt: (point: ScreenPoint, deltaY: number) => void;
  setPan: (pan: ScreenPoint) => void;
  setMode: (mode: CanvasMode) => void;
  setActiveTool: (tool: CanvasTool | null) => void;
  /** Sets the pending stand (a block ref, a block ref with the port — the
   * press's edge snap — or a free point with the frozen direction; the
   * `source` is the press's block, the self-pair guard; null clears the
   * stand and its attributes). */
  setPendingStand: (
    stand: { blockId?: string; free?: CanvasPoint; port?: CanvasPort; freePort?: CanvasPort; source?: string } | null,
    pressPoint?: CanvasPoint | null
  ) => void;
  setMarquee: (marquee: MarqueeState | null) => void;
  setKbFocusId: (id: string | null) => void;
  setPenPoints: (points: CanvasPoint[]) => void;
  /** The in-flight marquee's rectangle (screen space, normalized); null outside a drag. */
  marqueeRect: ScreenRect | null;
  /** The click-to-place command (the tool lands at the point; the tool resets). */
  onPlace: (point: CanvasPoint) => void;
  /**
   * The drag-to-size place: the shape lands at the point with the given
   * box (the marquee gesture's result) in one transact; the tool resets,
   * the preview drops. A rejected placement resets nothing else.
   */
  onPlaceSize: (tool: CanvasTool, point: CanvasPoint, size: { w: number; h: number }) => void;
  setPlacePreview: (preview: PlacePreview | null) => void;
  /** The pending preview (the cursor's point + the end's edge snap); null
   * drops the preview (the stand's cancel / the commit). */
  setConnectorPreview: (preview: EndpointPreview | null) => void;
  /** The hover snap (the pre-stand press preview); null drops it. */
  setConnectorHoverSnap: (snap: EndpointSnap | null) => void;
  /** The connector's endpoint pick (the second pick creates the connector). */
  onConnectorPick: (id: string) => void;
  /**
   * The connector's completion (the two-click's second pick or the
   * press-drag's release): creates the connector between the pending
   * stand and the second stand (a block ref, a port-snap when the pick
   * point stands near the block's port, or a free point at the pick
   * point). The free stands convert to the surface's local space at the
   * commit; the surface is the second block's (the first block's when the
   * second is free, the first surface when both stand free).
   */
  onConnectorCommit: (second: { blockId?: string; free?: CanvasPoint }, pickPoint: CanvasPoint) => void;
  /**
   * Opens the connector endpoint session (the selected line's handle
   * press): the line re-draws live from the preview point, the release
   * commits the endpoint (the port snap or the free point; the source
   * block's own port detaches to the free point). `pointer` is the
   * container-space, center-relative point (the screenToCanvas input).
   */
  beginConnectorEndpoint: (
    connectorId: string,
    which: "start" | "end",
    pointer: ScreenPoint,
    startClientX: number,
    startClientY: number
  ) => void;
  /** Feeds the endpoint session with a pointer move (the live re-draw). */
  moveConnectorEndpoint: (pointer: ScreenPoint) => void;
  /** Closes the session: commits the endpoint (one updateBlock) or cancels. */
  endConnectorEndpoint: (releaseClientX?: number, releaseClientY?: number) => void;
  /** Cancels the in-flight endpoint session without a commit (the Escape / pointercancel path). */
  cancelConnectorEndpoint: () => void;
  /**
   * Opens the connector's waypoint drag (a stored waypoint's handle press):
   * the line re-draws live through the preview point; the release commits
   * the waypoint's new position (one updateBlock). `pointer` is the
   * container-space, center-relative point (the screenToCanvas input).
   * Over the `seed` argument (the straight line's press-drag) the session
   * stands the NEW waypoint at `index` (the route's insert position — the
   * seed's point stands the route's nearest point): the release commits the
   * insert (one updateBlock); the no-drag release writes nothing.
   */
  beginConnectorWaypoint: (
    connectorId: string,
    index: number,
    pointer: ScreenPoint,
    startClientX: number,
    startClientY: number,
    seed?: CanvasPoint
  ) => void;
  /** Feeds the waypoint drag with a pointer move (the live re-draw). */
  moveConnectorWaypoint: (pointer: ScreenPoint) => void;
  /** Closes the waypoint drag: commits the new route (one updateBlock) or cancels. */
  endConnectorWaypoint: (releaseClientX?: number, releaseClientY?: number) => void;
  /** Cancels the in-flight waypoint drag without a commit. */
  cancelConnectorWaypoint: () => void;
  /**
   * Opens the orthogonal SEGMENT drag (a press on the selected line's straight
   * run): the run moves parallel to itself in the stepped canvas-px offsets
   * (the live re-draw), the release commits the adjusted route as the
   * connector's stored bends (one updateBlock — the route stands CUSTOM, the
   * automatic avoidance off) or clears the bends when the route flattens.
   */
  beginConnectorSegment: (connectorId: string, index: number, axis: "x" | "y", pointer: ScreenPoint) => void;
  /** Feeds the segment drag with a pointer move (the stepped parallel delta). */
  moveConnectorSegment: (pointer: ScreenPoint) => void;
  /** Closes the segment drag: commits the adjusted route (one updateBlock) or cancels. */
  endConnectorSegment: () => void;
  /** Cancels the in-flight segment drag without a commit. */
  cancelConnectorSegment: () => void;
  /** Adds a waypoint at the route's middle segment's midpoint (one updateBlock). */
  addConnectorWaypoint: (connectorId: string) => void;
  /** Removes the stored waypoint (one updateBlock; the empty route drops the attr). */
  removeConnectorWaypoint: (connectorId: string, index: number) => void;
  /** The pen stroke commit (the released drag). */
  onPen: (stroke: PenStroke) => void;
  /**
   * Opens a move session over the given ids (the snapshot reads the doc:
   * the stored geometry, or the synthesized default box when absent).
   */
  beginMove: (ids: string[], startClientX: number, startClientY: number) => void;
  /** Feeds the session with a pointer move (crosses the drag threshold at 3px). */
  moveDrag: (clientX: number, clientY: number) => void;
  /** Closes the session: commits the move (one transact) or cancels. */
  endMove: () => void;
  /** Cancels the in-flight session without a commit (the Escape path). */
  cancelMove: () => void;
  /** Opens a resize session (one item, one handle; the snapshot is the effective box). */
  beginResize: (id: string, handle: ResizeHandle, startClientX: number, startClientY: number) => void;
  /** Feeds the resize session with a pointer move (shift = the aspect lock). */
  resizeDrag: (clientX: number, clientY: number, shift: boolean) => void;
  /** Commits the resize (one setGeometry) or cancels. */
  endResize: () => void;
  /** Cancels the in-flight resize without a commit (the Escape / pointercancel path). */
  cancelResize: () => void;
}

export type { CanvasViewportState };
