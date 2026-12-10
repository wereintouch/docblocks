import { describe, expect, it } from "vitest";

import { resizeBox } from "../src/canvas/viewport";
import { placeDragBox } from "../src/canvas/viewport/utils";

describe("canvas grid boxes", () => {
  it("snaps drag placement center and dimensions", () => {
    expect(placeDragBox({ x: 3, y: 7 }, { x: 84, y: 72 }, false)).toEqual({ x: 40, y: 40, w: 80, h: 60 });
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
