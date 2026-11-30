/** The canvas geometry's constants (the default sizes, the port normals,
 * the canvas-only element types, the orthogonal's stub / detour /
 * tolerance). */
import type { BlockType } from "docblocks-core";

import type { CanvasPort } from "./models";

/** The canvas-only element types (they render ONLY inside a surface). */
const CANVAS_SUB_TYPES: readonly BlockType[] = ["shape", "connector", "canvas-text", "frame", "group"];

/** The default size (px) of a canvas element without a geometry. */
const DEFAULT_CANVAS_ITEM_SIZE = 100;

/** The default size (px) of the page miniature when the root carries no geometry. */
const DEFAULT_PAGE_SIZE = { w: 720, h: 960 } as const;

/** The port's outward normal (the curved line bows out from it). */
const PORT_NORMAL: Record<CanvasPort, { nx: number; ny: number }> = {
  north: { nx: 0, ny: -1 },
  east: { nx: 1, ny: 0 },
  south: { nx: 0, ny: 1 },
  west: { nx: -1, ny: 0 },
};

/** The canvas dot grid's world step (canvas px): the canvas view's grid
 * and the frame window's background grid share the one phase. */
const DOT_GRID_STEP_PX = 24;

/** The orthogonal endpoint's stub: the straight run along the port's
 * outward normal before the route's first bend. The run clears the
 * endpoint's arrowhead (11 px drawn back from the tip) with half the
 * arrow's base to spare (7 px), so the line visibly leaves the arrow's
 * base centre and only then turns. */
const ORTHO_STUB_PX = 18;
/** The orthogonal detour's offset beyond the endpoints' span (canvas px). */
const ORTHO_DETOUR_PX = 24;
/** The obstacle detour's clearance from the obstacle's edge (canvas px). */
const ORTHO_AVOID_MARGIN_PX = 12;
/** The route-avoidance's boundary tolerance (canvas px — a route 0.5px
 * off a figure's edge stands clear of it). */
const ROUTE_EPS = 0.5;
/** The single-bend pool's obstacle-edge cap per axis (the NEAREST edges
 * over the route's span — the pool's size stands off the sibling count).
 */
const SINGLE_BEND_EDGE_CAP = 8;
/** The U pool's obstacle-edge cap per axis (the same nearest stand — the
 * two-bend-line's corner pool over the dense surfaces). */
const U_EDGE_CAP = 6;

export {
  CANVAS_SUB_TYPES,
  DEFAULT_CANVAS_ITEM_SIZE,
  DOT_GRID_STEP_PX,
  DEFAULT_PAGE_SIZE,
  ORTHO_AVOID_MARGIN_PX,
  ORTHO_DETOUR_PX,
  ORTHO_STUB_PX,
  PORT_NORMAL,
  ROUTE_EPS,
  SINGLE_BEND_EDGE_CAP,
  U_EDGE_CAP,
};
