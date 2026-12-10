// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { dblclickLine, seededDoc } from "./canvas-connector-label.helpers";
import { dragTo, pressBlock, pressPointOf } from "./canvas-press";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

it("removes selected connector controls in view and restores Escape to the editor on return", async () => {
  const { doc, connector } = seededDoc();
  const app = (mode: "edit" | "view") => (
    <EditorProvider doc={doc} mode={mode}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const { container, rerender } = render(app("edit"));
  const canvas = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]')!;
  expect(document.activeElement).not.toBe(canvas);
  pressBlock(canvas, doc, connector);
  expect(canvas.querySelector('[data-slot="docblocks/connector-toolbar"]')).not.toBeNull();
  expect(canvas.querySelector('[data-slot="docblocks/connector-handles"]')).not.toBeNull();
  const before = JSON.stringify(doc.toJSON());
  rerender(app("view"));
  expect(canvas.querySelector('[data-slot="docblocks/connector-handles"]')).toBeNull();
  expect(canvas.querySelector('[data-slot="docblocks/connector-toolbar"]')).toBeNull();
  expect(canvas.querySelector('[data-slot="docblocks/canvas-item"][data-selected]')).toBeNull();
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(canvas);
  pressBlock(canvas, doc, connector);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(canvas.querySelector('[data-slot="docblocks/canvas-item"][data-selected]')).toBeNull();
  expect(JSON.stringify(doc.toJSON())).toBe(before);
});

it("does not steal focus from another editor or an unrelated control", async () => {
  const docs = ["owner", "other"].map((id) => {
    const doc = createDoc({ id, createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    return { doc, shape };
  });
  const app = (mode: "edit" | "view") => (
    <>
      <button>mode</button>
      <button>other control</button>
      {docs.map(({ doc }) => (
        <EditorProvider key={doc.meta.id} doc={doc} mode={mode}>
          <Editor view="canvas" />
        </EditorProvider>
      ))}
    </>
  );
  const { container, rerender, getByText } = render(app("edit"));
  const canvases = container.querySelectorAll<HTMLElement>('[data-slot="docblocks/canvas-view"]');
  getByText("mode").focus();
  rerender(app("view"));
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(getByText("mode"));
  pressBlock(canvases[0]!, docs[0]!.doc, docs[0]!.shape);
  getByText("mode").focus();
  rerender(app("view"));
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(canvases[0]);
  pressBlock(canvases[0]!, docs[0]!.doc, docs[0]!.shape);
  getByText("mode").focus();
  rerender(app("view"));
  canvases[1]!.focus();
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(canvases[1]);
  pressBlock(canvases[0]!, docs[0]!.doc, docs[0]!.shape);
  getByText("mode").focus();
  rerender(app("view"));
  getByText("other control").focus();
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(getByText("other control"));
});

it("does not choose between selected editors sharing one mode control", async () => {
  const docs = ["one", "two"].map((id) => {
    const doc = createDoc({ id, createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    return { doc, shape };
  });
  const app = (mode: "edit" | "view") => (
    <>
      <button>mode</button>
      {docs.map(({ doc }) => (
        <EditorProvider key={doc.meta.id} doc={doc} mode={mode}>
          <Editor view="canvas" />
        </EditorProvider>
      ))}
    </>
  );
  const { container, rerender, getByText } = render(app("edit"));
  const canvases = container.querySelectorAll<HTMLElement>('[data-slot="docblocks/canvas-view"]');
  docs.forEach(({ doc, shape }, i) => pressBlock(canvases[i]!, doc, shape));
  getByText("mode").focus();
  rerender(app("view"));
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(getByText("mode"));
});

it("cancels a move in progress when switching to view", () => {
  const doc = createDoc({ id: "access-drag", createdAt: "2026-10-10T00:00:00.000Z" });
  const surface = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
  const app = (mode: "edit" | "view") => (
    <EditorProvider doc={doc} mode={mode}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const { container, rerender } = render(app("edit"));
  const canvas = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]')!;
  const point = pressPointOf(doc, shape);
  fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, clientX: point.x, clientY: point.y });
  dragTo(canvas, { x: point.x + 40, y: point.y + 40 });
  const before = JSON.stringify(doc.toJSON());
  rerender(app("view"));
  expect(fireEvent.mouseDown(canvas)).toBe(true);
  fireEvent.pointerUp(canvas, { pointerId: 1, clientX: point.x + 40, clientY: point.y + 40 });
  rerender(app("edit"));
  expect(JSON.stringify(doc.toJSON())).toBe(before);
});

it("discards a connector label draft and restores editing focus", async () => {
  const { doc, connector } = seededDoc();
  const app = (mode: "edit" | "view") => (
    <>
      <button>mode</button>
      <EditorProvider doc={doc} mode={mode}>
        <Editor view="canvas" />
      </EditorProvider>
    </>
  );
  const { container, rerender } = render(app("edit"));
  const canvas = container.querySelector<HTMLElement>('[data-slot="docblocks/canvas-view"]')!;
  dblclickLine(canvas, doc, connector);
  const input = container.querySelector<HTMLInputElement>('[data-slot="docblocks/connector-label-edit"]')!;
  expect(input).not.toBeNull();
  fireEvent.change(input, { target: { value: "draft" } });
  const before = JSON.stringify(doc.toJSON());
  input.focus();
  rerender(app("view"));
  expect(container.querySelector('[data-slot="docblocks/connector-label-edit"]')).toBeNull();
  expect(JSON.stringify(doc.toJSON())).toBe(before);
  rerender(app("edit"));
  await Promise.resolve();
  expect(document.activeElement).toBe(canvas);
});
