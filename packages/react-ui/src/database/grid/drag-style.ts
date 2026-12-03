/** The in-flight column drag's cell style: the live transform (the
 *  stationary cells stand the parting shift with the transition); a frozen
 *  cell keeps its sticky seat and the dragged one rises above the group,
 *  an unfrozen cell takes the relative position for the transform. */
import type { CSSProperties } from "react";

import { GRID_DRAG_TRANSITION } from "./constants";

function columnDragStyle(dragDx: number, dragShifted: boolean, frozen: boolean): CSSProperties | null {
  if (dragDx === 0) return null;
  const transform: CSSProperties = {
    transform: `translateX(${dragDx}px)`,
    transition: dragShifted ? GRID_DRAG_TRANSITION : undefined,
  };
  if (!frozen) return { ...transform, position: "relative", zIndex: dragShifted ? undefined : 20 };
  return dragShifted ? transform : { ...transform, zIndex: 20 };
}

export { columnDragStyle };
