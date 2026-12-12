import { useEffect, useMemo, useRef, useState } from "react";

import type { BoardLaneKey } from "../bridge";

const LANE_SELECTOR = 'section[data-slot="docblocks/board-lane"][data-lane-key]';

function useVisibleLanes(keys: readonly BoardLaneKey[]) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<BoardLaneKey[]>([]);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const keysKey = JSON.stringify(keys);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let active = true;
    const ancestors: HTMLElement[] = [];
    for (let node: HTMLElement | null = scroller; node; node = node.parentElement) ancestors.push(node);
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);

    function measure() {
      if (!active || !scroller) return;
      const lanes = Array.from(scroller.querySelectorAll<HTMLElement>(LANE_SELECTOR));
      const styles = ancestors.map((element) => getComputedStyle(element));
      const hidden =
        document.visibilityState === "hidden" ||
        styles.some(
          (style) => style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse"
        );
      const board = scroller.getBoundingClientRect();
      let next: BoardLaneKey[] = [];
      if (!hidden && board.width === 0 && board.height === 0 && document.documentElement.clientWidth === 0) {
        next = keysRef.current.slice(0, 1);
      } else if (!hidden && board.width > 0 && board.height > 0) {
        let left = Math.max(0, board.left);
        let right = Math.min(window.innerWidth, board.right);
        let top = Math.max(0, board.top);
        let bottom = Math.min(window.innerHeight, board.bottom);
        for (let i = 1; i < ancestors.length; i++) {
          const style = styles[i]!;
          const bounds = ancestors[i]!.getBoundingClientRect();
          if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
            left = Math.max(left, bounds.left);
            right = Math.min(right, bounds.right);
          }
          if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
            top = Math.max(top, bounds.top);
            bottom = Math.min(bottom, bounds.bottom);
          }
        }
        const found = new Set<string>();
        for (const lane of lanes) {
          const style = getComputedStyle(lane);
          const bounds = lane.getBoundingClientRect();
          if (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            style.visibility !== "collapse" &&
            Math.min(right, bounds.right) > Math.max(left, bounds.left) &&
            Math.min(bottom, bounds.bottom) > Math.max(top, bounds.top)
          ) {
            const key = lane.getAttribute("data-lane-key");
            if (key !== null) found.add(key);
          }
        }
        next = keysRef.current.filter((key) => found.has(JSON.stringify(key)));
      }
      setVisible((previous) =>
        previous.length === next.length && previous.every((key, index) => key === next[index]) ? previous : next
      );
    }

    function refreshObserved() {
      resizeObserver?.disconnect();
      for (const element of [...ancestors, ...scroller!.querySelectorAll<HTMLElement>(LANE_SELECTOR)]) {
        resizeObserver?.observe(element);
      }
      measure();
    }

    const mutationObserver = new MutationObserver((changes) => {
      if (changes.some((change) => change.target === scroller && change.type === "childList")) refreshObserved();
      else if (
        changes.some(
          ({ target }) => target instanceof HTMLElement && (ancestors.includes(target) || target.matches(LANE_SELECTOR))
        )
      )
        measure();
    });
    mutationObserver.observe(scroller, {
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "data-lane-key"],
      childList: true,
      subtree: true,
    });
    for (const ancestor of ancestors.slice(1)) mutationObserver.observe(ancestor, { attributes: true });
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    document.addEventListener("visibilitychange", measure);
    refreshObserved();
    return () => {
      active = false;
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", measure);
    };
  }, [keysKey]);

  const currentVisible = useMemo(() => {
    const present = new Set(visible);
    return keysRef.current.filter((key) => present.has(key));
  }, [keysKey, visible]);

  return { scrollerRef, visible: currentVisible };
}

export { useVisibleLanes };
