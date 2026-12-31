import { cleanup, render } from "@testing-library/react";
import { afterEach, expect } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-11-06T00:00:00.000Z";

type TestDoc = ReturnType<typeof createDoc>;

interface Scene {
  doc: TestDoc;
  surface: string;
  a: string;
  b: string;
  frame: string;
  pageFrame: string;
}

/** The page-frame's scene: the surface + two shapes (one in the window's
 *  region, one far outside) + the canvas frame (the page-frame's target). */
function seedScene(doc: TestDoc): Omit<Scene, "doc"> {
  const surface = doc.insertBlock("surface");
  const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(a, { x: 10, y: 20, w: 50, h: 50 });
  const b = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(b, { x: 1000, y: 1000, w: 50, h: 50 });
  const frame = doc.insertBlock("frame", { title: "The frame" }, { parent: surface });
  doc.setGeometry(frame, { x: 100, y: 50, w: 300, h: 200 });
  const pageFrame = doc.insertBlock("frame", { frameId: frame });
  return { surface, a, b, frame, pageFrame };
}

/** Render the doc's page view; the scene's ids stand the queries. */
function renderScene(): Scene {
  const doc = createDoc({ id: "frame-page-doc", createdAt: CREATED_AT });
  const ids = seedScene(doc);
  render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  return { doc, ...ids };
}

/** The page-frame's window's box (the query's helper — the missing's error). */
function windowOf(pageFrame: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-slot="docblocks/frame-page"][data-block-id="${pageFrame}"]:not([data-slot="docblocks/row"])`
  );
  expect(row, "the page-frame's row should stand").not.toBeNull();
  const box = row!.querySelector<HTMLElement>('[data-slot="docblocks/frame-page-window"]');
  expect(box, "the window's box should stand").not.toBeNull();
  return box!;
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

export { CREATED_AT, renderScene, windowOf };
