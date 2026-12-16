// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { CanvasImage } from "../src/canvas/CanvasImage";
import { EditorProvider } from "../src/editor-provider";

class TestImage {
  naturalWidth = 640;
  naturalHeight = 480;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  vi.stubGlobal("Image", TestImage);
  vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(upload = vi.fn(async () => "opaque-id")) {
  const doc = createDoc({ id: "canvas-image" });
  const store = {
    upload,
    get: async () => ({
      blob: new Blob(["x"], { type: "image/png" }),
      meta: { name: "picture", mimeType: "image/png" },
    }),
    rename: vi.fn(),
    subscribe: () => () => {},
  };
  const result = render(
    <EditorProvider doc={doc} blobStore={store}>
      <Editor view="canvas" />
    </EditorProvider>
  );
  const input = result.container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("Missing image input");
  return { doc, upload, input, store, ...result };
}

function pick(input: HTMLInputElement, type = "image/png") {
  fireEvent.change(input, { target: { files: [new File(["x"], "image.png", { type })] } });
}

it("uploads and inserts an image in a single undoable transaction", async () => {
  const { doc, upload, input } = setup();
  pick(input);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  await waitFor(() => expect(Object.values(doc.toJSON().blocks).some((block) => block.type === "image")).toBe(true));
  const image = Object.values(doc.toJSON().blocks).find((block) => block.type === "image");
  expect(image).toMatchObject({ attrs: { src: "opaque-id" } });
  expect(image?.geometry).toEqual({ x: 0, y: 0, w: 320, h: 240 });
  doc.undo();
  expect(Object.values(doc.toJSON().blocks).some((block) => block.type === "image" || block.type === "surface")).toBe(
    false
  );
});

it("shows an error for an unsupported MIME and permits retry", async () => {
  const { upload, input } = setup();
  pick(input, "image/gif");
  await screen.findByRole("alert");
  expect(upload).not.toHaveBeenCalled();
  pick(input);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not insert after unmount while upload is pending", async () => {
  let finish: (id: string) => void = () => {};
  const upload = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      })
  );
  const { doc, input, unmount } = setup(upload);
  pick(input);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  unmount();
  finish("opaque-id");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(Object.values(doc.toJSON().blocks).some((block) => block.type === "image")).toBe(false);
});

it("does not insert after switching to view mode during upload", async () => {
  let finish: (id: string) => void = () => {};
  const upload = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      })
  );
  const { doc, input, rerender, store } = setup(upload);
  pick(input);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  rerender(
    <EditorProvider doc={doc} blobStore={store} mode="view">
      <Editor view="canvas" />
    </EditorProvider>
  );
  finish("opaque-id");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(Object.values(doc.toJSON().blocks).some((block) => block.type === "image")).toBe(false);
});

it("renders resolved image bytes with contain fit", async () => {
  const doc = createDoc({ id: "canvas-render-image" });
  const id = doc.insertBlock("image", { src: "opaque-id" });
  const block = doc.getBlock(id);
  if (!block) throw new Error("Missing image block");
  const store = {
    upload: vi.fn(),
    rename: vi.fn(),
    subscribe: () => () => {},
    get: vi.fn(async () => ({
      blob: new Blob(["x"], { type: "image/png" }),
      meta: { name: "picture", mimeType: "image/png" },
    })),
  };
  render(
    <EditorProvider doc={doc} blobStore={store}>
      <CanvasImage id={id} block={block} />
    </EditorProvider>
  );
  const image = await screen.findByRole("img", { name: "picture" });
  expect(image.getAttribute("src")).toBe("blob:test");
  expect(image.className).toContain("object-contain");
});
