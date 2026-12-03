/** The frozen group's separator shadow: the horizontal scroll position's
 *  gate (the shadow stands only while the content has scrolled under the
 *  frozen group — the leftmost position stands none, even when the content
 *  overflows) and the strip's height (the scroller's visible height,
 *  capped by the table's own height). The measurement follows the
 *  scroller's scroll and both boxes' resize. The effect stands passive: the
 *  scroll container's ref attaches over the parent's commit, after the
 *  table's own layout effects. */
import { useEffect, useState } from "react";
import type { RefObject } from "react";

interface GridFrozenShadow {
  /** The content has scrolled under the frozen group (the shadow's gate). */
  visible: boolean;
  /** The strip's height (px — the header row and the rows). */
  height: number;
}

function useGridFrozenShadow(
  scrollerRef: RefObject<HTMLDivElement | null>,
  tableRef: RefObject<HTMLDivElement | null>
): GridFrozenShadow {
  const [shadow, setShadow] = useState<GridFrozenShadow>({ visible: false, height: 0 });
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const measure = (): void => {
      const table = tableRef.current;
      const next: GridFrozenShadow = {
        visible: scroller.scrollLeft > 0,
        height: table === null ? 0 : Math.min(scroller.clientHeight, table.offsetHeight),
      };
      setShadow((current) => (current.visible === next.visible && current.height === next.height ? current : next));
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => scroller.removeEventListener("scroll", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (tableRef.current !== null) observer.observe(tableRef.current);
    return () => {
      scroller.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [scrollerRef, tableRef]);
  return shadow;
}

export { useGridFrozenShadow };
export type { GridFrozenShadow };
