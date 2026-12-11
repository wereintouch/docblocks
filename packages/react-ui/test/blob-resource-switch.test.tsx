// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import type { BlobRef, BlobStore } from "../src/blob-store";
import { useBlobFile } from "../src/blocks/use-blob-file";
import type { BlobFileState } from "../src/blocks/use-blob-file";
import { EditorProvider } from "../src/editor-provider";
import { CREATED_AT, makeMetaStore } from "./blob-meta.helpers";

const rendersBytes = (mimeType: string): boolean => mimeType !== "text/plain";
const rendersFromUrl = (mimeType: string): boolean => mimeType === "image/png";

const NEXT_META = { name: "next.txt", mimeType: "text/plain" };
const EMPTY_LOADING = { status: "loading", meta: null, animatePlaceholder: true };
const RESOURCE_CASES = [
  { status: "ready", mimeType: "application/pdf" },
  { status: "ready-meta", mimeType: "text/plain" },
  { status: "ready-url", mimeType: "image/png" },
  { status: "loading", mimeType: "application/pdf" },
] as const;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(RESOURCE_CASES)("when the previous resource is $status", ({ status, mimeType }) => {
  it.each(["file id", "store with the same file id"] as const)(
    "hides the old resource on the first render after switching %s",
    async (change) => {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:previous");
      const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
      const previousMeta = { name: "previous", mimeType, width: 300, height: 200 };
      const previous = makeMetaStore({ meta: previousMeta, downloadUrl: () => "/previous" });
      if (status === "loading") previous.get.mockReturnValue(new Promise<BlobRef>(() => {}));
      const next = makeMetaStore({ meta: NEXT_META, downloadUrl: () => "/next" });

      const sharedStore: BlobStore = {
        ...previous.store,
        getMeta: (id) => (id === "previous" ? previous.store.getMeta!(id) : next.store.getMeta!(id)),
        downloadUrl: (id) => (id === "previous" ? "/previous" : "/next"),
      };
      const record = vi.fn<(state: BlobFileState) => void>();
      function Probe({ fileId }: { fileId: string }) {
        const { state } = useBlobFile(fileId, rendersBytes, { eager: true, rendersFromUrl });
        record(state);
        return null;
      }

      const doc = createDoc({ id: "blob-resource-switch", createdAt: CREATED_AT });
      const tree = (store: BlobStore, fileId: string) => (
        <EditorProvider doc={doc} blobStore={store} mode="view">
          <Probe fileId={fileId} />
        </EditorProvider>
      );
      const sameStore = change === "file id";
      const { rerender } = render(tree(sameStore ? sharedStore : previous.store, "previous"));
      await waitFor(() =>
        expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ status, meta: previousMeta }))
      );

      record.mockClear();
      rerender(tree(sameStore ? sharedStore : next.store, sameStore ? "next" : "previous"));
      expect(record.mock.calls[0]).toEqual([EMPTY_LOADING]);
      await waitFor(() =>
        expect(record).toHaveBeenLastCalledWith({ status: "ready-meta", meta: NEXT_META, url: "/next" })
      );
      expect(record.mock.calls.some(([state]) => "meta" in state && state.meta?.name === previousMeta.name)).toBe(
        false
      );
      expect(next.getMeta).toHaveBeenCalledTimes(1);
      expect(next.get).not.toHaveBeenCalled();
      if (status === "ready") expect(revokeObjectURL).toHaveBeenCalledWith("blob:previous");
    }
  );
});
