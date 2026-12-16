// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

function setup(mode: "edit" | "view" = "edit") {
  const doc = createDoc({ id: `right-pan-${mode}`, createdAt: "2026-10-10T00:00:00.000Z" });
  const surface = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
  const { container } = render(
    <EditorProvider doc={doc} mode={mode}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const view = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]');
  const item = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-item"]');
  if (!view || !item) throw new Error("Canvas missing");
  return { doc, view, item };
}

function pan(view: HTMLElement) {
  const world = view.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]');
  const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(world?.style.transform ?? "");
  if (!match) throw new Error("Pan missing");
  return { x: Number(match[1]), y: Number(match[2]) };
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("right-button canvas pan", () => {
  it.each(["edit", "view"] as const)("pans over an item in %s mode without document writes", (mode) => {
    const { doc, view, item } = setup(mode);
    const before = pan(view);
    const json = JSON.stringify(doc.toJSON());
    fireEvent.pointerDown(item, { button: 2, buttons: 2, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(view, { buttons: 2, pointerId: 1, clientX: 160, clientY: 130 });
    expect(pan(view)).toEqual({ x: before.x + 60, y: before.y + 30 });
    fireEvent.pointerUp(view, { button: 2, pointerId: 1 });
    expect(JSON.stringify(doc.toJSON())).toBe(json);
  });

  it("drops a lost right-button pan even if the primary button remains held", () => {
    const { view } = setup();
    fireEvent.pointerDown(view, { button: 2, buttons: 2, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(view, { buttons: 2, pointerId: 1, clientX: 30, clientY: 20 });
    const before = pan(view);
    fireEvent.pointerMove(view, { buttons: 1, pointerId: 1, clientX: 60, clientY: 50 });
    expect(pan(view)).toEqual(before);
  });

  it("stops panning after cancellation and release", () => {
    const { view } = setup();
    fireEvent.pointerDown(view, { button: 2, buttons: 2, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(view, { buttons: 2, pointerId: 1, clientX: 30, clientY: 20 });
    fireEvent.pointerCancel(view, { pointerId: 1 });
    const before = pan(view);
    fireEvent.pointerMove(view, { buttons: 2, pointerId: 1, clientX: 50, clientY: 40 });
    expect(pan(view)).toEqual(before);
    fireEvent.pointerDown(view, { button: 2, buttons: 2, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(view, { button: 2, buttons: 0, pointerId: 1 });
    fireEvent.pointerMove(view, { buttons: 2, pointerId: 1, clientX: 50, clientY: 40 });
    expect(pan(view)).toEqual(before);
  });

  it("suppresses the surface context menu but leaves chrome and editable controls alone", () => {
    const { view } = setup();
    const input = document.createElement("input");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const plaintext = document.createElement("div");
    plaintext.setAttribute("contenteditable", "plaintext-only");
    const select = document.createElement("select");
    const chrome = document.createElement("div");
    chrome.dataset.slot = "docblocks/canvas-chrome";
    view.append(input, editable, plaintext, select, chrome);
    expect(fireEvent.contextMenu(view)).toBe(false);
    for (const target of [input, editable, plaintext, select, chrome]) {
      expect(fireEvent.contextMenu(target)).toBe(true);
      const before = pan(view);
      fireEvent.pointerDown(target, { button: 2, buttons: 2, pointerId: 2, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(view, { buttons: 2, pointerId: 2, clientX: 30, clientY: 30 });
      expect(pan(view)).toEqual(before);
    }
  });
});
