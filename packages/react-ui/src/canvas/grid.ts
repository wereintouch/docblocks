import type { Geometry } from "docblocks-core";

const GRID_STEP = 10;
const SIZE_STEP = GRID_STEP * 2;

/** Ties go toward positive infinity on both axes. Coordinates never retain negative zero. */
function snapGrid(value: number): number {
  return Math.round(value / GRID_STEP) * GRID_STEP || 0;
}

function snapSize(value: number): number {
  return Math.max(1, Math.round(value / SIZE_STEP)) * SIZE_STEP;
}

function snapPoint(point: { x: number; y: number }) {
  return { x: snapGrid(point.x), y: snapGrid(point.y) };
}

function snapBox(box: Geometry, keepSize = false): Geometry {
  return { ...snapPoint(box), w: keepSize ? box.w : snapSize(box.w), h: keepSize ? box.h : snapSize(box.h) };
}

function snapPortT(t: number, length: number): number {
  if (!(length > 0) || !Number.isFinite(t)) return 0.5;
  return Math.min(length, Math.max(0, snapGrid(t * length))) / length;
}

export { GRID_STEP, snapBox, snapGrid, snapPoint, snapPortT, snapSize };
