import { GRID_STEP } from "../grid";
import { RESIZE_FLOOR_PX } from "./constants";
import type { Box } from "./models";

function snapAspectSize(box: Box, scale: number, minWidth: number, minHeight: number): { w: number; h: number } | null {
  const step = GRID_STEP * 2;
  const width = box.w / step;
  const height = box.h / step;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return null;

  let a = width;
  let b = height;
  while (b !== 0) [a, b] = [b, a % b];
  const unitW = (width / a) * step;
  const unitH = (height / a) * step;
  const minimum = Math.max(
    1,
    Math.ceil(RESIZE_FLOOR_PX / unitW),
    Math.ceil(RESIZE_FLOOR_PX / unitH),
    Math.ceil(minWidth / unitW),
    Math.ceil(minHeight / unitH)
  );
  const multiple = Math.max(minimum, Math.round(a * scale));
  return { w: unitW * multiple, h: unitH * multiple };
}

export { snapAspectSize };
