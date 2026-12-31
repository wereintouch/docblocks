import { type RefObject, useEffect, useState } from "react";

import type { BlockId } from "docblocks-core";

const PRELOAD = "800px 0px";
const SCROLL_SETTLE_MS = 90;

type Band = Map<BlockId, HTMLElement>;
const EMPTY_BAND: Band = new Map();

/** Scrolling needs the text, not the offscreen editing controls. Wait for the
 * viewport to settle before measuring a fresh set of drag targets, except
 * during a drag, when crossing a boundary needs the next targets immediately. */
function useRowBand(
  ref: RefObject<HTMLElement | null>,
  order: BlockId[],
  root: Element | null,
  readOnly: boolean,
  dragging: BlockId | null
): Band {
  const [band, setBand] = useState<Band>(EMPTY_BAND);
  // Reordering during a drag moves existing elements. Their observers remain valid.
  const settledOrder = dragging === null ? order : null;
  useEffect(() => {
    const group = ref.current;
    if (!group || readOnly) {
      setBand(EMPTY_BAND);
      return;
    }
    const rows = group.querySelectorAll<HTMLElement>(":scope > [data-windowed-row]");
    if (typeof IntersectionObserver === "undefined") {
      setBand(new Map(Array.from(rows, (row) => [row.dataset.blockId!, row])));
      return;
    }
    let timer: number | undefined;
    let first = true;
    const visible: Band = new Map();
    const publish = () => {
      const next = new Map(visible);
      const focused = document.activeElement?.closest<HTMLElement>("[data-windowed-row]");
      if (focused?.parentElement === group) next.set(focused.dataset.blockId!, focused);
      setBand(next);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const row = entry.target;
          if (!(row instanceof HTMLElement)) continue;
          const id = row.dataset.blockId!;
          if (entry.isIntersecting || id === dragging) visible.set(id, row);
          else visible.delete(id);
        }
        window.clearTimeout(timer);
        if (first || dragging !== null) publish();
        else timer = window.setTimeout(publish, SCROLL_SETTLE_MS);
        first = false;
      },
      { root, rootMargin: PRELOAD }
    );
    for (const row of rows) observer.observe(row);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [ref, settledOrder, root, readOnly, dragging]);
  return readOnly ? EMPTY_BAND : band;
}

export { useRowBand };
