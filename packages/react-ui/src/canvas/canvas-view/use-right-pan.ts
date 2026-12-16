import { useEffect } from "react";
import type { RefObject } from "react";

function isRightPanTarget(container: HTMLElement, target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    container.contains(target) &&
    target.closest(
      '[data-slot="docblocks/canvas-chrome"], [contenteditable]:not([contenteditable="false"]), input, textarea, select'
    ) === null
  );
}

function useRightPan(containerRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const onContextMenu = (event: MouseEvent) => {
      if (isRightPanTarget(container, event.target)) event.preventDefault();
    };
    container.addEventListener("contextmenu", onContextMenu);
    return () => container.removeEventListener("contextmenu", onContextMenu);
  }, [containerRef]);
}

export { isRightPanTarget, useRightPan };
