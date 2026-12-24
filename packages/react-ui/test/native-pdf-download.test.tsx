// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlobStore } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";
const MIME_TYPE = "application/pdf";

function pdf(name: string, version: string) {
  const bytes = `%PDF-1.7\n% ${version}\n%%EOF`;
  return { bytes, blob: new Blob([bytes], { type: MIME_TYPE }), meta: { name, mimeType: MIME_TYPE } };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(["file", "image"] as const)("keeps a native %s PDF downloadable after storage replaces it", async (type) => {
  const original = pdf("first.pdf", "original");
  const replacement = pdf("replacement.pdf", "replacement");
  let current = original;
  let notify: (() => void) | undefined;
  const store: BlobStore = {
    get: async () => current,
    upload: async () => "attachment",
    rename: async () => current.meta,
    subscribe: (_id, listener) => {
      notify = listener;
      return () => (notify = undefined);
    },
  };
  const urls = new Map<string, Blob>();
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    if (!(blob instanceof Blob)) throw new TypeError("PDF object URLs require a Blob");
    const url = `blob:pdf-${urls.size + 1}`;
    urls.set(url, blob);
    return url;
  });
  const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL");
  const doc = createDoc({ id: "doc-native-pdf", createdAt: CREATED_AT });
  if (type === "file") doc.insertBlock("file", { fileId: "attachment" });
  else doc.insertBlock("image", { src: "attachment" });
  const neighboringBlock = doc.insertBlock("paragraph");
  doc.insertText(neighboringBlock, 0, "Neighbor stays visible");
  const { container } = render(
    <EditorProvider doc={doc} blobStore={store} mode="view">
      <Editor />
    </EditorProvider>
  );
  await act(async () => {});

  const frame = container.querySelector<HTMLIFrameElement>(`iframe[data-slot="docblocks/${type}-pdf"]`)!;
  expect(frame.getAttribute("sandbox")).toBe("");
  // The download must be outside the frame: it remains available when the frame cannot be displayed.
  frame.hidden = true;
  const initialLink = screen.getByRole("link", { name: original.meta.name });
  const initialUrl = initialLink.getAttribute("href");
  expect(initialUrl).toBe(frame.getAttribute("src"));
  expect(initialLink.getAttribute("download")).toBe(original.meta.name);

  await act(async () => {
    current = replacement;
    notify!();
  });

  const currentLink = screen.getByRole("link", { name: replacement.meta.name });
  const currentUrl = currentLink.getAttribute("href")!;
  expect(screen.queryByRole("link", { name: original.meta.name })).toBeNull();
  expect(currentLink.getAttribute("download")).toBe(replacement.meta.name);
  expect(currentUrl).not.toBe(initialUrl);
  expect(currentUrl).toBe(frame.getAttribute("src"));
  expect(await readBlob(urls.get(currentUrl)!)).toBe(replacement.bytes);
  expect(revokeObjectURL).toHaveBeenCalledWith(initialUrl);
  expect(createObjectURL).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Neighbor stays visible")).toBeTruthy();
});
