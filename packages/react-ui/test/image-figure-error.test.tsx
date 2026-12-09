// @vitest-environment jsdom
// The image figure's img error handling: the DOM error event over a valid
// URL (the URL is assigned, but the browser's own load fails — a 404, a
// decode failure) swaps the figure for the placeholder card's static stand
// (`data-state="error"`), and a new URL (the block's src edit) recovers the
// figure — over the library's object URL and over the store's direct URL.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlobStore } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-11-26T00:00:00.000Z";

function imageEl(): HTMLImageElement | null {
  return document.querySelector<HTMLImageElement>('[data-slot="docblocks/image"]');
}

function errorCard(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="docblocks/image-placeholder"][data-state="error"]');
}

/** The bytes' path: the store's `get` resolves the payload, the object URL
 *  stands the img's src. */
function renderBytesImage() {
  let sequence = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:seq-${++sequence}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const store: BlobStore = {
    get: async () => ({
      blob: new Blob(["pic"]),
      meta: { name: "pic.png", mimeType: "image/png", width: 800, height: 600 },
    }),
    upload: async () => "up-1",
    rename: async () => ({ name: "pic.png", mimeType: "image/png" }),
    subscribe: () => () => {},
  };
  const doc = createDoc({ id: "doc-figure-error", createdAt: CREATED_AT });
  const imageId = doc.insertBlock("image", { src: "key-1" });
  const utils = render(
    <EditorProvider doc={doc} blobStore={store}>
      <Editor />
    </EditorProvider>
  );
  return { doc, imageId, ...utils };
}

/** The direct URL's path: the store's `downloadUrl` stands the img's src. */
function renderDirectUrlImage() {
  const store: BlobStore = {
    get: async () => ({ blob: new Blob(["pic"]), meta: { name: "pic.png", mimeType: "image/png" } }),
    upload: async () => "up-1",
    rename: async () => ({ name: "pic.png", mimeType: "image/png" }),
    subscribe: () => () => {},
    getMeta: async () => ({ name: "pic.png", mimeType: "image/png", width: 800, height: 600 }),
    downloadUrl: (fileId: string) => `/api/blobs/${fileId}`,
  };
  const doc = createDoc({ id: "doc-figure-error", createdAt: CREATED_AT });
  const imageId = doc.insertBlock("image", { src: "key-1" });
  const utils = render(
    <EditorProvider doc={doc} blobStore={store}>
      <Editor />
    </EditorProvider>
  );
  return { doc, imageId, ...utils };
}

async function settle(): Promise<void> {
  await act(async () => {});
  await act(async () => {});
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the image figure's img error", () => {
  it("stands the fallback card over the img's DOM error event (a valid URL that fails to load)", async () => {
    const { imageId } = renderBytesImage();
    await settle();
    const img = imageEl();
    expect(img, "the figure's img should stand").not.toBeNull();
    expect(img!.getAttribute("src")).toBe("blob:seq-1");

    // The URL is valid and assigned; the browser's own load fails.
    act(() => {
      fireEvent.error(img!);
    });
    await settle();

    expect(imageEl()).toBeNull();
    const card = errorCard();
    expect(card, "the fallback card should render").not.toBeNull();
    expect(card!.getAttribute("data-block-id")).toBe(imageId);
    // The static stand: the resolution succeeded, so no spinner.
    expect(card!.querySelector(".animate-spin")).toBeNull();
  });

  it("recovers the figure over a new URL and fails again over a second error", async () => {
    const { doc, imageId } = renderBytesImage();
    await settle();
    const img = imageEl();
    expect(img!.getAttribute("src")).toBe("blob:seq-1");

    act(() => {
      fireEvent.error(img!);
    });
    await settle();
    expect(errorCard()).not.toBeNull();

    // The block's src switches: the new URL is assigned, the error state is
    // per URL, so the figure stands again.
    act(() => {
      doc.updateBlock(imageId, { src: "key-2" });
    });
    await settle();
    expect(errorCard()).toBeNull();
    const recovered = imageEl();
    expect(recovered, "the figure should recover over the new URL").not.toBeNull();
    expect(recovered!.getAttribute("src")).toBe("blob:seq-2");

    // A second error on the new URL stands the fallback again — the state
    // is not a one-time latch.
    act(() => {
      fireEvent.error(recovered!);
    });
    await settle();
    expect(imageEl()).toBeNull();
    expect(errorCard()).not.toBeNull();
  });

  it("recovers over the store's direct URL stand (a new URL from the block's src)", async () => {
    const { doc, imageId } = renderDirectUrlImage();
    await settle();
    const img = imageEl();
    expect(img!.getAttribute("src")).toBe("/api/blobs/key-1");

    act(() => {
      fireEvent.error(img!);
    });
    await settle();
    expect(errorCard()).not.toBeNull();

    act(() => {
      doc.updateBlock(imageId, { src: "key-2" });
    });
    await settle();
    expect(errorCard()).toBeNull();
    expect(imageEl()?.getAttribute("src")).toBe("/api/blobs/key-2");
  });
});
