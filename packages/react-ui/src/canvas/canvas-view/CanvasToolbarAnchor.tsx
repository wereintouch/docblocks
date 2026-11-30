/**
 * The box-anchored floating toolbar's anchor: the placement (the above /
 * the flipped below stand, `./toolbar-placement`) + the toolbar's own
 * measured size (it varies with the sections and the text controls — the
 * flip and the horizontal clamp read it). The children render unpositioned;
 * the anchor owns the absolute stand and the canvas chrome's pointer
 * contract (`onMouseDown` stays with each toolbar's own body).
 */
import type { CSSProperties, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import { placeToolbar } from "./toolbar-placement";
import type { ToolbarSize } from "./toolbar-placement";

const EMPTY_SIZE: ToolbarSize = { width: 0, height: 0 };

function CanvasToolbarAnchor({
  centerX,
  boxTop,
  boxBottom,
  container,
  children,
}: {
  /** The toolbar's center over the canvas's center (screen px). */
  centerX: number;
  /** The box's top edge over the canvas's center (screen px). */
  boxTop: number;
  /** The box's bottom edge over the canvas's center (screen px). */
  boxBottom: number;
  /** The canvas's measured size (screen px; zero over the unmeasured stand). */
  container: ToolbarSize;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<ToolbarSize>(EMPTY_SIZE);

  // The toolbar's own size (the flip and the clamp read it): the layout
  // effect re-places the box before the paint, and the observer follows the
  // toolbar's re-render (the text controls' sections swap the width).
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = (): void => {
      const next = { width: element.offsetWidth, height: element.offsetHeight };
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const placement = placeToolbar(centerX, boxTop, boxBottom, container, size);
  const style: CSSProperties = {
    left: `calc(50% + ${placement.left}px)`,
    top: `calc(50% + ${placement.top}px)`,
    transform: placement.transform,
  };
  return (
    <div ref={ref} data-slot="docblocks/canvas-toolbar-anchor" className="absolute z-50" style={style}>
      {children}
    </div>
  );
}

export { CanvasToolbarAnchor };
