// @vitest-environment jsdom
// The file block's lazy resolution over the viewport gate: the stable
// wrapper that survives the placeholder/card swap (the gate's target stays
// observed after the file resolves), and the store change that defers over
// the band's exit and lands in place on the band's re-entry.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlobStore } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";
import {
  enterBand,
  exitBand,
  makeStore,
  observed,
  resetLazyStand,
  standBelowFold,
  standObservers,
} from "./lazy-blob.helpers";

const CREATED_AT = "2026-11-26T00:00:00.000Z";
const FILE_ID = "file-1";

/** The resolved file card (the ready / ready-meta stand). */
function fileCard(): HTMLElement {
  const card = document.querySelector<HTMLElement>('[data-slot="docblocks/file-card"]');
  expect(card, "the file card should render").not.toBeNull();
  return card!;
}

function filePlaceholder(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="docblocks/file-placeholder"]');
}

function downloadHref(): string | null | undefined {
  return fileCard().querySelector<HTMLAnchorElement>('[data-slot="docblocks/file-download"]')?.getAttribute("href");
}

function fileName(): string | null | undefined {
  return fileCard().querySelector('[data-slot="docblocks/file-name"]')?.textContent;
}

function renderFile(store: BlobStore) {
  const doc = createDoc({ id: "doc-file-lazy", createdAt: CREATED_AT });
  const fileId = doc.insertBlock("file", { fileId: FILE_ID });
  const utils = render(
    <EditorProvider doc={doc} blobStore={store}>
      <Editor />
    </EditorProvider>
  );
  return { doc, fileId, ...utils };
}

afterEach(() => {
  cleanup();
  resetLazyStand();
});

describe("the file block's lazy resolution", () => {
  it("keeps the gate's target over the placeholder/card swap (the stable wrapper)", async () => {
    standObservers();
    standBelowFold();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:file");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const { store, get } = makeStore({
      meta: { name: "book.xlsx", mimeType: "application/vnd.ms-excel" },
      getMeta: true,
    });

    renderFile(store);
    await act(async () => {});
    expect(filePlaceholder()?.getAttribute("data-state")).toBe("loading");
    expect(get).not.toHaveBeenCalled();

    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    expect(filePlaceholder()).toBeNull();
    const card = fileCard();
    expect(downloadHref()).toBe("blob:file");

    // The gate's target is the block's stable wrapper, not the unmounted
    // placeholder card: it stays in the document and contains the resolved
    // card.
    const stableBox = observed();
    expect(stableBox, "the gate's target should stand").toBeDefined();
    expect(document.contains(stableBox!)).toBe(true);
    expect(stableBox!.contains(card)).toBe(true);
  });

  it("defers a store change outside the band and lands it in place on the re-entry", async () => {
    standObservers();
    standBelowFold();
    let sequence = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:seq-${++sequence}`);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const { store, get, getMeta } = makeStore({
      meta: { name: "book.xlsx", mimeType: "application/vnd.ms-excel" },
      getMeta: true,
    });

    renderFile(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    expect(getMeta).toHaveBeenCalledTimes(1);
    const firstHref = downloadHref();
    const firstBox = observed();

    // Out of band: the store's change defers — no re-read, no transfer, the
    // previous view stands.
    exitBand();
    await act(async () => {
      await store.rename(FILE_ID, "book-2.xlsx");
    });
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    expect(getMeta).toHaveBeenCalledTimes(1);
    expect(fileName()).toBe("book.xlsx");
    expect(observed()).toBe(firstBox);

    // The re-entry re-reads the fresh state and lands it in place (no
    // placeholder return, the object URL's swap).
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(2);
    expect(getMeta).toHaveBeenCalledTimes(2);
    expect(filePlaceholder()).toBeNull();
    expect(fileName()).toBe("book-2.xlsx");
    expect(downloadHref()).not.toBe(firstHref);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstHref);
    expect(observed()).toBe(firstBox);
  });
});
