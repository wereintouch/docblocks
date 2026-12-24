// The canvas unit's cross-unit surface: the canvas-view renderers, the state
// store, and the font catalog import canvas through this barrel (one entry per
// unit). The viewport sub-unit's own barrel (./viewport) still stands for
// intra-canvas consumers; this re-exports the viewport surface the canvas view
// needs, alongside the flat canvas files (the toolbar, the clipboard, the fit/
// insert/nudge helpers, the z-order, the shape fonts).

export { CanvasDock } from "./CanvasDock";
export { copyCanvasItems, pasteCanvasItems } from "./clipboard";
export type { CanvasClipboard } from "./clipboard";
export { ConnectorToolbar } from "./ConnectorToolbar";
export { canvasContentBox, fitView } from "./fit";
export { connectorWaypointPoints } from "./geometry";
export { dissolveGroup, findParentSurface, firstSurface, makeGroup } from "./insert";
export { autoMembership } from "./membership";
export { NUDGE_KEYS, nudgeDelta, nudgeGate, nudgeSelection } from "./nudge";
export { ShapeToolbar, CanvasTextToolbar, ShapeTextControls } from "./shape-toolbar";
export {
  SHAPE_FONT_OPTIONS,
  SHAPE_FONT_STACKS,
  SHAPE_TEXT_DEFAULT_SIZE,
  SHAPE_TEXT_WEIGHTS,
  textStyleOf,
} from "./text-fonts";
export { zPositionOf } from "./ZOrderMenu";
export { ZOrderToolbar } from "./ZOrderToolbar";
export {
  MOVE_THRESHOLD_PX,
  canvasToScreen,
  marqueeRect,
  penStroke,
  readCanvasViewport,
  rectsIntersect,
  screenToCanvas,
  useCanvasViewport,
  CanvasViewportStoreContext,
} from "./viewport";
export {
  connectorPressStand,
  connectorPreviewFrom,
  connectorPreviewPoint,
  placeDragBox,
  snapAnySurfaceEdge,
  snapEndpointEdge,
} from "./viewport/utils";
export type {
  Box,
  CanvasMode,
  CanvasPoint,
  CanvasTool,
  CanvasViewportState,
  CanvasViewportStore,
  MovePreview,
  ResizeHandle,
} from "./viewport";
