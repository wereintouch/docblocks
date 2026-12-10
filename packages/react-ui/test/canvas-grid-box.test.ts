import { describe, expect, it } from "vitest";

import { resizeBox } from "../src/canvas/viewport";
import { placeDragBox } from "../src/canvas/viewport/utils";

describe("canvas grid boxes", () => {
  it("keeps the snapped press corner fixed while crossing either axis", () => {
    const start = { x: 0, y: 10 };
    expect(placeDragBox(start, { x: 84, y: 72 }, false)).toEqual({ x: 40, y: 40, w: 80, h: 60 });
    expect(placeDragBox(start, { x: -84, y: 72 }, false)).toEqual({ x: -40, y: 40, w: 80, h: 60 });
    expect(placeDragBox(start, { x: -84, y: -52 }, false)).toEqual({ x: -40, y: -20, w: 80, h: 60 });
    expect(placeDragBox(start, { x: 1, y: 9 }, false)).toEqual({ x: 10, y: 0, w: 20, h: 20 });
  });

  it("resizes on the size grid while keeping the opposite edge anchored", () => {
    expect(resizeBox({ x: 0, y: 0, w: 100, h: 80 }, "e", 13, 0, false)).toEqual({
      x: 10,
      y: 0,
      w: 120,
      h: 80,
    });
  });
});
