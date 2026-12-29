import type { MouseEvent } from "react";

function menuItemHoverIndex({ currentTarget, target, relatedTarget }: MouseEvent<HTMLDivElement>, selector: string) {
  const item = target instanceof Element ? target.closest(selector) : null;
  if (!(item instanceof HTMLElement) || !currentTarget.contains(item)) return;
  if (relatedTarget instanceof Node && item.contains(relatedTarget)) return;

  const index = item.dataset.menuIndex;
  if (index === undefined || index === "") return;
  const parsed = Number(index);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export { menuItemHoverIndex };
