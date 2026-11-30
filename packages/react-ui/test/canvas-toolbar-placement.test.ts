/**
 * The floating toolbars' placement over the canvas: the above-the-box
 * stand while the toolbar fits inside the canvas's visible area, the flip
 * below the box near the canvas's top edge (a toolbar pushed out of the
 * canvas lands under the consumer's header and takes no press), the
 * clamp inside the canvas's vertical band and width, and the legacy
 * above-the-box stand over the unmeasured toolbar.
 */
import { describe, expect, it } from "vitest";

import { placeToolbar } from "../src/canvas/canvas-view/toolbar-placement";

/** The canvas's measured size (screen px): 800x600 — the top edge at -300. */
const CONTAINER = { width: 800, height: 600 };
/** The toolbar's measured size: the shape toolbar's own. */
const TOOLBAR = { width: 276, height: 46 };

describe("placeToolbar", () => {
  it("stands above the box's top edge while the toolbar fits", () => {
    // The box's top at 100 (center-relative): the toolbar's top stands at
    // 100 - 48 - 46 = 6, inside the canvas (the top edge at -300).
    expect(placeToolbar(0, 100, 180, CONTAINER, TOOLBAR)).toEqual({
      left: 0,
      top: 52,
      transform: "translate(-50%, -100%)",
    });
  });

  it("flips below the box's bottom edge near the canvas's top edge", () => {
    // The box's top at -260: the above stand's top (-354) leaves the canvas.
    expect(placeToolbar(0, -260, -180, CONTAINER, TOOLBAR)).toEqual({
      left: 0,
      top: -172,
      transform: "translate(-50%, 0)",
    });
  });

  it("clamps the flipped stand into the canvas's bottom edge", () => {
    // A tall box over the whole canvas: the flip below would overflow the
    // bottom (300) — the toolbar clamps to the band's end.
    expect(placeToolbar(0, -260, 280, CONTAINER, TOOLBAR)).toEqual({
      left: 0,
      top: 254,
      transform: "translate(-50%, 0)",
    });
  });

  it("clamps the horizontal center into the canvas's width", () => {
    // The canvas's half width is 400; the toolbar's half width 138: the
    // center's range is [-262, 262].
    expect(placeToolbar(380, 100, 180, CONTAINER, TOOLBAR).left).toBe(262);
    expect(placeToolbar(-380, 100, 180, CONTAINER, TOOLBAR).left).toBe(-262);
    // A canvas narrower than the toolbar keeps the box's center.
    expect(placeToolbar(380, 100, 180, { width: 200, height: 600 }, TOOLBAR).left).toBe(380);
  });

  it("keeps the legacy above-the-box stand over the unmeasured toolbar", () => {
    // The first frame / the jsdom: no size — the above stand without the
    // height's read (the flip's measure lands before the paint).
    expect(placeToolbar(0, -260, -180, CONTAINER, { width: 0, height: 0 })).toEqual({
      left: 0,
      top: -308,
      transform: "translate(-50%, -100%)",
    });
    // The unmeasured container (the jsdom's zero size) stands the same.
    expect(placeToolbar(10, -260, -180, { width: 0, height: 0 }, TOOLBAR)).toEqual({
      left: 10,
      top: -172,
      transform: "translate(-50%, 0)",
    });
  });
});
