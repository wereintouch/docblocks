// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { connectorsOf, renderCanvas as renderConnectorCanvas } from "./canvas-connector-preview.helpers";
import { pressBlock } from "./canvas-press";
import { click, renderCanvas } from "./canvas-selection.helpers";

afterEach(cleanup);

it("hides object controls while space pan is held without writing", () => {
  const r = renderCanvas();
  click(r, r.a);
  expect(r.view.querySelector('[data-slot="docblocks/canvas-handle"]')).not.toBeNull();
  const before = JSON.stringify(r.json());
  fireEvent.keyDown(r.view, { key: " " });
  expect(r.view.querySelector('[data-slot="docblocks/canvas-handle"]')).toBeNull();
  fireEvent.keyUp(r.view, { key: " " });
  expect(r.view.querySelector('[data-slot="docblocks/canvas-handle"]')).not.toBeNull();
  expect(JSON.stringify(r.json())).toBe(before);
});

it("routes title chip presses to pan and blocks title editing", () => {
  const doc = createDoc({ id: "pan-title", createdAt: "2026-10-10T00:00:00.000Z" });
  const surface = doc.insertBlock("surface");
  const group = doc.insertBlock("group", { members: [], title: "Board" }, { parent: surface });
  doc.setGeometry(group, { x: 0, y: 0, w: 200, h: 120 });
  const { container } = render(
    <EditorProvider doc={doc}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const view = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]')!;
  const chip = view.querySelector<HTMLElement>('[data-slot="docblocks/group-title"]')!;
  const before = JSON.stringify(doc.toJSON());
  fireEvent.keyDown(view, { key: " " });
  expect(chip.style.pointerEvents).toBe("none");
  fireEvent.pointerDown(chip, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(view, { clientX: 40, clientY: 20, buttons: 1, pointerId: 1 });
  fireEvent.pointerUp(view, { pointerId: 1 });
  fireEvent.dblClick(chip);
  expect(view.querySelector('[data-slot="docblocks/group-title-edit"]')).toBeNull();
  expect(view.querySelector<HTMLElement>('[data-slot="docblocks/canvas-world"]')!.style.transform).toContain("40px");
  expect(JSON.stringify(doc.toJSON())).toBe(before);
  fireEvent.keyUp(view, { key: " " });
  fireEvent.dblClick(chip);
  const input = view.querySelector<HTMLInputElement>('[data-slot="docblocks/group-title-edit"]')!;
  fireEvent.change(input, { target: { value: "Draft" } });
  fireEvent.keyDown(view, { key: " " });
  fireEvent.blur(input);
  expect(doc.getBlock(group)).toMatchObject({ type: "group", attrs: { title: "Draft" } });
  expect(view.querySelector('[data-slot="docblocks/group-title-edit"]')).toBeNull();
});

it.each([150, 500])("preserves a pending connector across a pan released at x=%i", (releaseX) => {
  const r = renderConnectorCanvas();
  fireEvent.click(r.view.querySelector<HTMLElement>('[data-tool="connector"]')!);
  fireEvent.pointerDown(r.view, { clientX: -50, clientY: 0, button: 0, buttons: 1, pointerId: 1 });
  fireEvent.pointerUp(r.view, { clientX: -50, clientY: 0, pointerId: 1 });
  const previewEnd = r.previewLine()!.getAttribute("x2");

  fireEvent.keyDown(r.view, { key: " " });
  fireEvent.pointerDown(r.view, { clientX: 0, clientY: 100, button: 0, buttons: 1, pointerId: 2 });
  fireEvent.pointerMove(r.view, { clientX: 100, clientY: 100, buttons: 1, pointerId: 2 });
  expect(r.previewLine()!.getAttribute("x2")).toBe(previewEnd);
  fireEvent.keyUp(r.view, { key: " " });
  fireEvent.pointerUp(r.view, { clientX: releaseX, clientY: 0, pointerId: 2 });
  expect(connectorsOf(r.doc)).toHaveLength(0);
  expect(r.previewLine()).not.toBeNull();

  fireEvent.pointerDown(r.view, { clientX: 150, clientY: 0, button: 0, buttons: 1, pointerId: 3 });
  expect(connectorsOf(r.doc)).toHaveLength(1);
  expect(r.previewLine()).toBeNull();
});

it("hides the selected untitled control while panning", () => {
  const doc = createDoc({ id: "pan-title-controls", createdAt: "2026-10-10T00:00:00.000Z" });
  const surface = doc.insertBlock("surface");
  const group = doc.insertBlock("group", { members: [] }, { parent: surface });
  doc.setGeometry(group, { x: 0, y: 0, w: 200, h: 120 });
  const { container } = render(
    <EditorProvider doc={doc}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const view = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]')!;
  pressBlock(view, doc, group);
  expect(view.querySelector('[data-slot="docblocks/group-title-menu"]')).not.toBeNull();
  fireEvent.keyDown(view, { key: " " });
  expect(view.querySelector('[data-slot="docblocks/group-title-menu"]')).toBeNull();
  fireEvent.keyUp(view, { key: " " });
  expect(view.querySelector('[data-slot="docblocks/group-title-menu"]')).not.toBeNull();
});
