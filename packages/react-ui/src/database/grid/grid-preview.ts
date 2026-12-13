import type { CSSProperties } from "react";

import { GRID_DRAG_TRANSITION } from "./constants";

function gridPreviewStyle(
  widths: number[],
  frozenCount: number,
  dragFrom: number,
  dragDx: number,
  dragShiftOf: (index: number) => number
): CSSProperties {
  // Earlier headers cover the next sticky cell by half a resize seam.
  // The frozen prefix therefore also stays above the scrolling headers.
  const style: Record<string, string> = { "--grid-header-z": String(21 + widths.length) };
  let left = 0;
  widths.forEach((width, index) => {
    if (index < frozenCount) {
      style[`--grid-left-${index}`] = `${left}px`;
      left += width;
    }
    const dragged = index === dragFrom;
    const dx = dragged ? dragDx : dragShiftOf(index);
    if (dx === 0) return;
    style[`--grid-transform-${index}`] = `translateX(${dx}px)`;
    style[`--grid-position-${index}`] = "relative";
    if (dragged) style[`--grid-z-${index}`] = "20";
    else style[`--grid-transition-${index}`] = GRID_DRAG_TRANSITION;
  });
  return style;
}

export { gridPreviewStyle };
