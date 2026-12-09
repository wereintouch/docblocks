import type { Geometry } from "docblocks-core";

import { snapBox, snapGrid } from "../grid";
import type { CanvasPoint } from "../viewport";
import { DEFAULT_ITEM } from "./constants";
import type { CanvasClipboard, ClipboardItem } from "./models";

function clipboardBox(item: ClipboardItem): Geometry {
  return snapBox(item.geometry ?? DEFAULT_ITEM, item.type === "shape" && Array.isArray(item.attrs?.points));
}

function clipboardDelta(clipboard: CanvasClipboard, center: CanvasPoint): CanvasPoint {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { item } of clipboard.entries) {
    if (item.type === "connector") continue;
    const box = clipboardBox(item);
    minX = Math.min(minX, box.x - box.w / 2);
    minY = Math.min(minY, box.y - box.h / 2);
    maxX = Math.max(maxX, box.x + box.w / 2);
    maxY = Math.max(maxY, box.y + box.h / 2);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0 };
  return { x: snapGrid(center.x - (minX + maxX) / 2), y: snapGrid(center.y - (minY + maxY) / 2) };
}

export { clipboardBox, clipboardDelta };
