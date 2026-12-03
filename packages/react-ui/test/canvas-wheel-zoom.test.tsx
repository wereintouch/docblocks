// @vitest-environment jsdom
// The wheel's gesture over the canvas container (the native non-passive
// listener): the pointer mode pans (the 1:1 screen px, the shift's
// horizontal axis — pinned in `canvas-wheel.test.tsx`), the hand mode and
// the active tools zoom at the cursor (the delta accumulates to the 100 px
// step threshold, the point under the pointer stands fixed), and the
// pinch (ctrl/cmd) zooms in the pointer mode. Plus the M key's mode
// switch (the select mode; the dock's button icon stands the current
// mode).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

interface Rendered {
  view: HTMLElement;
  world: () => HTMLElement;
  /** The viewport's state over the world's stand (the screen's pan + the
   * zoom — the zoom's layout stand: the world's translate stands in the
   * zoomed's local space, the screen's read stands the zoom's
   * multiplication back). */
  viewport: () => { panX: number; panY: number; zoom: number };
  pageText: () => HTMLElement;
}

function renderCanvas(): Rendered {
  const doc = createDoc({ id: "wheel-doc", createdAt: CREATED_AT });
  const paragraph = doc.insertBlock("paragraph");
  doc.insertText(paragraph, 0, "the line");
  const surface = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
  const { container } = render(
    <EditorProvider doc={doc}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const view = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]');
  if (view === null) throw new Error("the canvas view is missing");
  return {
    view,
    world: () => {
      const el = view.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]');
      if (el === null) throw new Error("the canvas world is missing");
      return el;
    },
    viewport: () => {
      const el = view.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]');
      if (el === null) throw new Error("the canvas world is missing");
      const match = el.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
      const zoom = el.style.zoom === "" ? 1 : parseFloat(el.style.zoom);
      return {
        panX: match === null ? 0 : parseFloat(match[1]!) * zoom,
        panY: match === null ? 0 : parseFloat(match[2]!) * zoom,
        zoom,
      };
    },
    pageText: () => {
      const el = view.querySelector<HTMLElement>('[data-slot="docblocks/block-content"]');
      if (el === null) throw new Error("the page's text is missing");
      return el;
    },
  };
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("the wheel's zoom at the cursor", () => {
  it("the pinch (ctrl+wheel) zooms in at the pointer in the select mode (the point under the cursor stands fixed)", () => {
    const r = renderCanvas();
    expect(r.viewport()).toEqual({ panX: 0, panY: 0, zoom: 1 });

    // The pinch's notch (120 px) over the (100, 50) screen point (the
    // jsdom rect stands zero — the point is the client coords): the zoom
    // stands the continuous scale 1 → exp(0.005 * 120) = 1.8221 and the
    // pan compensates so the canvas point (100, 50) stays under the
    // cursor (the fixed-point invariant — the smooth stand, no step).
    fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: -120, ctrlKey: true });
    const v = r.viewport();
    expect(v.zoom).toBeCloseTo(1.8221);
    expect(v.panX).toBeCloseTo(-82.21);
    expect(v.panY).toBeCloseTo(-41.11);
    // The invariant: (100 - (-82.21)) / 1.8221 ≈ 100 (the pre-zoom canvas x).
  });

  it("the pinch's delta stands the proportional scale (no step threshold)", () => {
    const r = renderCanvas();

    // The small pinch event: the zoom reacts immediately (the 60 px delta
    // under the 100 px step threshold stands the scale, not the no-op).
    fireEvent.wheel(r.view, { clientX: 0, clientY: 0, deltaY: -60, ctrlKey: true });
    const v = r.viewport();
    expect(v.panX).toBe(0);
    expect(v.panY).toBe(0);
    expect(v.zoom).toBeCloseTo(Math.exp(0.3));
  });

  it("the pinch reacts on every event (the deltas compose proportionally, no threshold)", () => {
    const r = renderCanvas();

    // Two small pinch events (zoom out, 60 px each): the continuous
    // scale composes (1 → exp(-0.3) → 0.5488) — no threshold, no step
    // reset.
    fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: 60, ctrlKey: true });
    fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: 60, ctrlKey: true });
    const v = r.viewport();
    expect(v.zoom).toBeCloseTo(0.5488);
    expect(v.panX).toBeCloseTo(45.12);
    expect(v.panY).toBeCloseTo(22.56);
    // The fixed-point invariant: (100 - 45.12) / 0.5488 ≈ 100.
  });

  it("the pinch stands no-op at the zoom bounds (the zoom and the pan keep)", () => {
    const r = renderCanvas();

    // Eight pinch notches out stand the 25% floor (1 → 0.9 → … → 0.3 → 0.25).
    for (let i = 0; i < 8; i += 1) {
      fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: 120, ctrlKey: true });
    }
    expect(r.viewport().zoom).toBeCloseTo(0.25);
    const atBound = r.viewport();

    // The ninth notch stands no step (the bound) — the state keeps.
    fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: 120, ctrlKey: true });
    expect(r.viewport()).toEqual(atBound);
  });

  it("zooms at the cursor in the pan mode too (the wheel is the zoom, not the pan)", () => {
    const r = renderCanvas();
    // The hand's toggle: the pan mode.
    fireEvent.click(screen.getByLabelText("Switch to the pan mode"));
    expect(screen.getByLabelText("Switch to the select mode")).toBeTruthy();

    // The wheel over the (100, 50) point: the zoom steps in (the pan
    // compensates the zoom — not a grab drag).
    fireEvent.wheel(r.view, { clientX: 100, clientY: 50, deltaY: -120 });
    const v = r.viewport();
    expect(v.zoom).toBeCloseTo(1.1);
    expect(v.panX).toBeCloseTo(-10);
    expect(v.panY).toBeCloseTo(-5);
  });
});

describe("the M key's mode switch", () => {
  it("stands the select mode (the dock's button icon stands the current mode)", () => {
    const r = renderCanvas();

    // The select mode stands the pointer's icon.
    expect(screen.getByLabelText("Switch to the pan mode")).toBeTruthy();

    // The hand's toggle: the pan mode stands the hand's icon.
    fireEvent.click(screen.getByLabelText("Switch to the pan mode"));
    expect(screen.getByLabelText("Switch to the select mode")).toBeTruthy();
    expect(screen.getByLabelText("Switch to the select mode").querySelector("svg path")?.getAttribute("d")).toBe(
      "M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"
    );

    // The M key: back to the select mode (the pointer's icon).
    fireEvent.keyDown(r.view, { key: "m" });
    const select = screen.getByLabelText("Switch to the pan mode");
    expect(select.getAttribute("aria-pressed")).toBe("false");
    expect(select.querySelector("svg path")?.getAttribute("d")).toBe(
      "M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"
    );
  });

  it("stands no-op in the select mode (the doc stands)", () => {
    const r = renderCanvas();
    const before = r.viewport();
    fireEvent.keyDown(r.view, { key: "m" });
    expect(r.viewport()).toEqual(before);
    expect(screen.getByLabelText("Switch to the pan mode")).toBeTruthy();
  });

  it('stands the physical M over a non-US layout (the `key: "ь"` over `KeyM`)', () => {
    const r = renderCanvas();
    fireEvent.click(screen.getByLabelText("Switch to the pan mode"));
    expect(screen.getByLabelText("Switch to the select mode")).toBeTruthy();
    // The Cyrillic ЙЦУКЕН's M key: the character differs, the physical key
    // stands the mode's switch.
    fireEvent.keyDown(r.view, { key: "ь", code: "KeyM" });
    expect(screen.getByLabelText("Switch to the pan mode")).toBeTruthy();
  });

  it("stands off over the editing surface (the m is typed, the mode stands)", () => {
    const r = renderCanvas();
    // The pan mode first.
    fireEvent.click(screen.getByLabelText("Switch to the pan mode"));
    expect(screen.getByLabelText("Switch to the select mode")).toBeTruthy();

    // The M key from the page's text (the editing surface): the letter's
    // default stands (the "m" is typed) and the mode stands the pan
    // (the letters stand no hotkey over the text — the typed character
    // must land).
    const text = r.pageText();
    // The window's bubble listener stands last in the propagation (after
    // the React root's handler) — the defaultPrevented is the handler's
    // own call.
    let prevented = false;
    const listener = (event: Event) => {
      prevented = event.defaultPrevented;
    };
    window.addEventListener("keydown", listener);
    fireEvent.keyDown(text, { key: "m" });
    window.removeEventListener("keydown", listener);
    expect(prevented).toBe(false);
    expect(screen.getByLabelText("Switch to the select mode")).toBeTruthy();
  });
});
