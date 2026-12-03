/** The grid's horizontal overflow's stand: whether the table's content
 *  width exceeds the scroll container (the frozen group's separator
 *  shadow's gate — the shadow stands only while content actually scrolls
 *  under the frozen group). */
import { useLayoutEffect, useState } from "react";

function useGridOverflow(tableRef: { current: HTMLDivElement | null }): boolean {
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (table === null) return;
    const scroller = table.parentElement;
    if (scroller === null) return;
    const measure = (): void => {
      const next = scroller.scrollWidth > scroller.clientWidth + 1;
      setOverflowing((current) => (current === next ? current : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(table);
    return () => observer.disconnect();
  }, [tableRef]);
  return overflowing;
}

export { useGridOverflow };
