// @vitest-environment jsdom
// The media fullscreen's overlay (the image / the page-frame): the hover
// menu's entry in every mode, the portal's dialog over the body's scroll
// lock, the content's viewport share, and the closes (the X, the backdrop,
// the Escape — no doc write).
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { renderScene } from "./frame-page.helpers";
import { CREATED_AT, IMAGE_STORE } from "./image-block.helpers";

const IMAGE_LABEL = "Expand the image to fullscreen";
const FRAME_LABEL = "Expand the frame to fullscreen";

/** The image doc over the mode (the blob resolve flushed). */
async function renderImage(mode: "edit" | "view" | "published" = "edit") {
  const doc = createDoc({ id: `doc-image-${mode}`, createdAt: CREATED_AT });
  doc.insertBlock("image", { src: "key-1" });
  const view =
    mode === "published"
      ? render(
          <EditorProvider doc={doc} mode="published" publishedDoc={doc} blobStore={IMAGE_STORE}>
            <Editor />
          </EditorProvider>
        )
      : render(
          <EditorProvider doc={doc} mode={mode} blobStore={IMAGE_STORE}>
            <Editor />
          </EditorProvider>
        );
  await act(async () => {});
  return { doc, view };
}

const overlayOf = () => document.querySelector<HTMLElement>('[data-slot="docblocks/media-fullscreen-overlay"]');
const maximizeOf = (slot: string) => document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("the image's fullscreen entry", () => {
  it("stands the hover menu's button in the edit / the view / the published's modes", async () => {
    for (const mode of ["edit", "view", "published"] as const) {
      await renderImage(mode);
      const button = maximizeOf("docblocks/image-maximize");
      expect(button.getAttribute("aria-label")).toBe(IMAGE_LABEL);
      expect(button.getAttribute("title")).toBe("Fullscreen");
      cleanup();
    }
  });

  it("opens the portaled dialog over the same url and closes on the X (the body's scroll restored)", async () => {
    const { doc } = await renderImage();
    const before = JSON.stringify(doc.toJSON());
    fireEvent.click(maximizeOf("docblocks/image-maximize"));

    const overlay = overlayOf()!;
    expect(overlay).not.toBeNull();
    expect(overlay.getAttribute("role")).toBe("dialog");
    expect(overlay.getAttribute("aria-modal")).toBe("true");
    expect(overlay.getAttribute("aria-label")).toBe(IMAGE_LABEL);
    expect(document.body.style.overflow).toBe("hidden");
    const img = document.querySelector<HTMLImageElement>('[data-slot="docblocks/image-fullscreen"]')!;
    expect(img.src).toBe(document.querySelector<HTMLImageElement>('img[data-slot="docblocks/image"]')!.src);
    expect(img.className).toContain("max-h-[80vh]");
    expect(img.className).toContain("max-w-[80vw]");

    fireEvent.click(document.querySelector('[data-slot="docblocks/media-fullscreen-close"]')!);
    expect(overlayOf()).toBeNull();
    expect(document.body.style.overflow).toBe("");
    // The overlay is a view state: the document stands untouched.
    expect(JSON.stringify(doc.toJSON())).toBe(before);
  });

  it("closes on the backdrop's click, and keeps the content's own clicks open", async () => {
    await renderImage();
    fireEvent.click(maximizeOf("docblocks/image-maximize"));
    fireEvent.click(document.querySelector('[data-slot="docblocks/image-fullscreen"]')!);
    expect(overlayOf()).not.toBeNull();
    fireEvent.click(overlayOf()!);
    expect(overlayOf()).toBeNull();
  });

  it("closes on the Escape key (the view's mode too)", async () => {
    await renderImage("view");
    fireEvent.click(maximizeOf("docblocks/image-maximize"));
    expect(overlayOf()).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(overlayOf()).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });
});

describe("the page-frame's fullscreen entry", () => {
  const VIEWPORT_WIDTH = 1024;
  const VIEWPORT_HEIGHT = 768;

  it("opens the frame's whole box contain-fitted to the viewport's 80% share", () => {
    const { pageFrame } = renderScene();
    const button = maximizeOf("docblocks/frame-page-maximize");
    expect(button.getAttribute("aria-label")).toBe(FRAME_LABEL);
    fireEvent.click(button);

    const box = document.querySelector<HTMLElement>('[data-slot="docblocks/frame-page-fullscreen"]')!;
    expect(box).not.toBeNull();
    expect(box.getAttribute("aria-label")).toBe("Frame: The frame");
    const width = Number.parseFloat(box.style.width);
    const height = Number.parseFloat(box.style.height);
    // The frame stands 300x200: the width's share binds (the height's side
    // stands under the 80%).
    expect(width).toBeCloseTo(0.8 * VIEWPORT_WIDTH, 5);
    expect(width).toBeLessThanOrEqual(0.8 * VIEWPORT_WIDTH + 0.01);
    expect(height).toBeLessThanOrEqual(0.8 * VIEWPORT_HEIGHT + 0.01);
    // The proportions stand (the whole box, never a clip).
    expect(width / height).toBeCloseTo(300 / 200, 5);
    // The window's content stands inside the expanded box (the inert
    // copy's parity with the inline window).
    expect(box.querySelector('[data-slot="docblocks/frame-window-content"]')).not.toBeNull();
    // The inline window stands a view state too: the doc's block keeps
    // its own reference and no write happens.
    expect(document.querySelector(`[data-block-id="${pageFrame}"]`)).not.toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.querySelector('[data-slot="docblocks/frame-page-fullscreen"]')).toBeNull();
  });

  it("stands the button in the published's mode (the snapshot's read-only stand)", () => {
    const doc = createDoc({ id: "frame-pub-doc", createdAt: CREATED_AT });
    const surface = doc.insertBlock("surface");
    const frame = doc.insertBlock("frame", { title: "alpha" }, { parent: surface });
    doc.setGeometry(frame, { x: 100, y: 50, w: 300, h: 200 });
    const pageFrame = doc.insertBlock("frame", { frameId: frame });
    render(
      <EditorProvider doc={doc} mode="published" publishedDoc={doc}>
        <Editor />
      </EditorProvider>
    );
    expect(document.querySelector(`[data-block-id="${pageFrame}"]`)).not.toBeNull();
    expect(maximizeOf("docblocks/frame-page-maximize")).not.toBeNull();
  });

  it("stands the button in the view's mode", () => {
    const doc = createDoc({ id: "frame-view-doc", createdAt: CREATED_AT });
    const surface = doc.insertBlock("surface");
    const frame = doc.insertBlock("frame", { title: "alpha" }, { parent: surface });
    doc.setGeometry(frame, { x: 100, y: 50, w: 300, h: 200 });
    const pageFrame = doc.insertBlock("frame", { frameId: frame });
    render(
      <EditorProvider doc={doc} mode="view">
        <Editor />
      </EditorProvider>
    );
    expect(document.querySelector(`[data-block-id="${pageFrame}"]`)).not.toBeNull();
    expect(maximizeOf("docblocks/frame-page-maximize")).not.toBeNull();
  });
});
