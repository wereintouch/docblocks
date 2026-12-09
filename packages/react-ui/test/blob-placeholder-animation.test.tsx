// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlobMeta } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";
import {
  enterBand,
  exitBand,
  makeStore,
  placeholder,
  renderImage,
  resetLazyStand,
  standBelowFold,
  standObservers,
} from "./lazy-blob.helpers";

afterEach(() => {
  cleanup();
  resetLazyStand();
});

it.each(["image", "file"] as const)(
  "animates the %s loader during metadata lookup but not while bytes are deferred",
  async (type) => {
    standObservers();
    standBelowFold();
    let finishLookup!: (meta: BlobMeta) => void;
    const metadata = new Promise<BlobMeta>((resolve) => {
      finishLookup = resolve;
    });
    const { store } = makeStore({
      meta: { name: "picture.png", mimeType: "image/png" },
      getMeta: () => metadata,
      get: () => new Promise(() => {}),
    });
    const doc = createDoc({ id: "pending" });
    if (type === "image") doc.insertBlock("image", { src: "pending-image" });
    else doc.insertBlock("file", { fileId: "pending-file" });
    const { container } = render(
      <EditorProvider doc={doc} blobStore={store}>
        <Editor />
      </EditorProvider>
    );
    await act(async () => {});
    const icon = () => container.querySelector(`[data-slot="docblocks/${type}-placeholder"] svg`);
    expect(icon()?.classList.contains("animate-spin")).toBe(true);
    await act(async () => finishLookup({ name: "picture.png", mimeType: "image/png" }));
    expect(icon()?.classList.contains("animate-spin")).toBe(false);
    enterBand();
    expect(icon()?.classList.contains("animate-spin")).toBe(true);
    exitBand();
    expect(icon()?.classList.contains("animate-spin")).toBe(false);
  }
);

it.each(["lazy", "eager", "no observer"] as const)(
  "keeps the %s animation policy without a metadata lookup",
  async (policy) => {
    standBelowFold();
    if (policy === "no observer") vi.stubGlobal("IntersectionObserver", undefined);
    else standObservers();
    const { store } = makeStore({
      meta: { name: "picture.png", mimeType: "image/png" },
      get: () => new Promise(() => {}),
    });
    renderImage(store, { blobLoading: policy === "eager" ? "eager" : "lazy" });
    await act(async () => {});
    const spinning = () => placeholder()?.querySelector("svg")?.classList.contains("animate-spin");
    expect(spinning()).toBe(policy !== "lazy");
    if (policy === "lazy") {
      enterBand();
      expect(spinning()).toBe(true);
      exitBand();
      expect(spinning()).toBe(false);
    }
  }
);
