import { type PointerEvent, useLayoutEffect, useRef } from "react";

import type { BridgeColumn } from "../bridge";

/** Virtual rows have no wrapper. Visit only the previous and next row, not the entire grid. */
function useGridRowHover(columns: readonly BridgeColumn[]) {
  const marked = useRef<Element[]>([]);

  function clear() {
    for (const cell of marked.current) cell.removeAttribute("data-row-hover");
    marked.current.length = 0;
  }

  function mark(cell: Element) {
    clear();
    const id = cell.getAttribute("data-row-id");
    let first = cell;
    while (first.previousElementSibling?.getAttribute("data-row-id") === id) first = first.previousElementSibling;
    for (let item: Element | null = first; item?.getAttribute("data-row-id") === id; item = item.nextElementSibling) {
      item.setAttribute("data-row-hover", "");
      marked.current.push(item);
    }
  }

  // The trailing rail survives columns being hidden or revealed under a stationary pointer.
  useLayoutEffect(() => {
    const rail = marked.current.at(-1);
    if (!rail?.isConnected) clear();
    else if (marked.current.length !== columns.length + 1 || marked.current.some((cell) => !cell.isConnected)) {
      mark(rail);
    }
  }, [columns]);

  function hover({ target, currentTarget }: PointerEvent<HTMLDivElement>) {
    const cell = target instanceof Element ? target.closest("[data-row-id]") : null;
    if (cell?.parentElement !== currentTarget) return clear();
    if (!cell.hasAttribute("data-row-hover")) mark(cell);
  }

  return { onPointerOver: hover, onPointerLeave: clear };
}

export { useGridRowHover };
