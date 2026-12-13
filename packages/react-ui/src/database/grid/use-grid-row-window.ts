import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { gridRowWindow } from "./grid-row-window";

function useGridRowWindow(
  scrollerRef: RefObject<HTMLDivElement | null>,
  tableRef: RefObject<HTMLDivElement | null>,
  count: number,
  rowHeight: number
): [number, number] {
  const [range, setRange] = useState(() => gridRowWindow(count, 0, 0, rowHeight));
  useEffect(() => {
    const scroller = scrollerRef.current;
    const table = tableRef.current;
    if (!scroller || !table) return;
    const update = () => {
      const header = table.querySelector<HTMLElement>('[data-slot="docblocks/database-header-cell"]');
      const top =
        scroller.getBoundingClientRect().top -
        table.getBoundingClientRect().top -
        (header?.getBoundingClientRect().height ?? 0);
      // The normal track can be overridden by the consumer's theme.
      const sample = table.querySelector<HTMLElement>('[data-slot="docblocks/database-cell"]');
      const track = sample?.getBoundingClientRect().height || rowHeight;
      const next = gridRowWindow(count, top, scroller.clientHeight, track);
      setRange((current) => (current[0] === next[0] && current[1] === next[1] ? current : next));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    let frame: number | undefined;
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (frame === undefined)
              frame = requestAnimationFrame(() => {
                frame = undefined;
                update();
              });
          });
    observer?.observe(scroller);
    observer?.observe(table);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [scrollerRef, tableRef, count, rowHeight]);
  return [Math.min(count, range[0]), Math.min(count, range[1])];
}

export { useGridRowWindow };
