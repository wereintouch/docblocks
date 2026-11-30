/**
 * The box-anchored floating toolbars' placement over the canvas's visible
 * area (the shapes' stand, the canvas-text's, the containers'): above the
 * box's top edge as the default; the box stands too close to the canvas's
 * top — the toolbar flips below the box's bottom edge (a toolbar pushed
 * out of the canvas lands under the consumer's header and takes no press).
 * The horizontal stand clamps the toolbar inside the canvas's width. The
 * coordinates are screen px, container-center relative (the chrome's
 * `calc(50% + X)` stand); the unmeasured toolbar (the first frame, the
 * jsdom) keeps the legacy above-the-box stand.
 */
import { TOOLBAR_OFFSET_PX } from "./constants";

/** The clearance between the box's bottom edge and the flipped toolbar (px). */
const TOOLBAR_FLIP_GAP_PX = 8;

interface ToolbarSize {
  width: number;
  height: number;
}

interface ToolbarPlacement {
  left: number;
  top: number;
  transform: string;
}

const ABOVE_TRANSFORM = "translate(-50%, -100%)";
const BELOW_TRANSFORM = "translate(-50%, 0)";

/**
 * The toolbar's placement: above the box's top edge when the toolbar's own
 * height fits between the box and the canvas's top edge, below the box's
 * bottom edge otherwise (clamped into the canvas's vertical band when the
 * flipped stand overflows it). The horizontal center clamps into the
 * canvas's width.
 */
function placeToolbar(
  centerX: number,
  boxTop: number,
  boxBottom: number,
  container: ToolbarSize,
  toolbar: ToolbarSize
): ToolbarPlacement {
  const measured = toolbar.height > 0;
  const containerTop = -container.height / 2;
  const containerBottom = container.height / 2;
  const fitsAbove = !measured || boxTop - TOOLBAR_OFFSET_PX - toolbar.height >= containerTop;
  let top: number;
  let transform: string;
  if (fitsAbove) {
    top = boxTop - TOOLBAR_OFFSET_PX;
    transform = ABOVE_TRANSFORM;
  } else {
    top = boxBottom + TOOLBAR_FLIP_GAP_PX;
    transform = BELOW_TRANSFORM;
    if (top + toolbar.height > containerBottom) top = containerBottom - toolbar.height;
  }
  const halfWidth = toolbar.width / 2;
  const left =
    measured && container.width > toolbar.width
      ? Math.min(Math.max(centerX, -container.width / 2 + halfWidth), container.width / 2 - halfWidth)
      : centerX;
  return { left, top, transform };
}

export { TOOLBAR_FLIP_GAP_PX, placeToolbar };
export type { ToolbarPlacement, ToolbarSize };
