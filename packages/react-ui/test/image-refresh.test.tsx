// @vitest-environment jsdom
// The image block's refresh over the resolved stand (the figure's URL is
// set): the transient read failure's stand (the last successful view stays;
// the store's notify re-reads), the deferred refresh's retry over the band's
// re-entry (a transient failure keeps the retry armed), the store's
// definitive rejection's stand (the resolved view is discarded for the
// missing's card, the object URL's revocation), the resource's change's
// stand (the id / store's switch discards the previous rendering), and the
// initial read's failure (the missing's stand over an absent view, the
// notify's recovery).
import { act, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { BlobNotFoundError } from "../src/shared/errors";
import {
  IMAGE_ID,
  enterBand,
  exitBand,
  image,
  makeStore,
  placeholder,
  renderImage,
  resetLazyStand,
  standBelowFold,
  standObservers,
} from "./lazy-blob.helpers";

/** The object URL's stand's sequence (the `blob:seq-n`'s stand). */
function standUrls() {
  let sequence = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:seq-${++sequence}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const url = (n: number): string => `blob:seq-${n}`;
  return url;
}

afterEach(() => {
  cleanup();
  resetLazyStand();
});

describe("the image block's refresh over the resolved stand", () => {
  it("keeps the last authorized rendering over a transient get's rejection (the retry's replacement)", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store, get, getMeta } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    const firstSrc = url(1);

    // The rejection lands after the figure's URL is set: the store's notify
    // re-reads the head, and the bytes' read rejects transiently.
    get.mockImplementationOnce(async () => {
      throw new Error("the worker's stand is down");
    });
    await act(async () => {
      await store.rename(IMAGE_ID, "pic2.png");
    });
    await act(async () => {});

    // The last authorized rendering stands (the placeholder's return is the
    // confirmed rejection's stand, not the transient failure's).
    expect(getMeta).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(2);
    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe(firstSrc);

    // The retry (the next store's notification) replaces it in place.
    await act(async () => {
      await store.rename(IMAGE_ID, "pic3.png");
    });
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(3);
    expect(image()?.getAttribute("src")).toBe(url(2));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });

  it("keeps the last authorized rendering over a transient getMeta's rejection", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store, get, getMeta } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    const firstSrc = url(1);

    // The head's lookup rejects transiently over the resolved stand: the
    // bytes' phase never stands, the previous rendering stands.
    getMeta.mockImplementationOnce(async () => {
      throw new Error("the head's lookup timed out");
    });
    await act(async () => {
      await store.rename(IMAGE_ID, "pic2.png");
    });
    await act(async () => {});

    expect(getMeta).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(1);
    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe(firstSrc);
  });

  it("discards the resolved view over the confirmed get's rejection (the missing's stand)", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store, get } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    const firstSrc = url(1);

    // The store's confirmed rejection (the id stands no blob) lands after
    // the figure's URL is set: the resolved view is discarded — the
    // missing's stand, the object URL's revocation.
    get.mockImplementationOnce(async () => {
      throw new BlobNotFoundError(`Blob not found: ${IMAGE_ID}`);
    });
    await act(async () => {
      await store.rename(IMAGE_ID, "gone.png");
    });
    await act(async () => {});

    expect(image()).toBeNull();
    expect(placeholder()?.getAttribute("data-state")).toBe("missing");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });

  it("discards the resolved view over the confirmed getMeta's rejection", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store, getMeta } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    const firstSrc = url(1);

    getMeta.mockImplementationOnce(async () => {
      throw new BlobNotFoundError(`Blob not found: ${IMAGE_ID}`);
    });
    await act(async () => {
      await store.rename(IMAGE_ID, "gone.png");
    });
    await act(async () => {});

    expect(image()).toBeNull();
    expect(placeholder()?.getAttribute("data-state")).toBe("missing");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });

  it("discards the last authorized rendering over the id's switch (the resource's change's stand)", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    const { doc, imageId } = renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    const firstSrc = url(1);

    // The block's src switches over a fresh id: the previous rendering
    // stands no stand over the switch (the fresh resolution's URL, the old
    // object URL's revocation).
    act(() => {
      doc.updateBlock(imageId, { src: "img-2" });
    });
    await act(async () => {});
    await act(async () => {});

    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe(url(2));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });

  it("discards the last authorized rendering over the store's switch", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    const { doc, rerender } = renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    const firstSrc = url(1);

    // The provider's store switches: the previous rendering stands no stand
    // over the switch (the fresh store's resolution, the old object URL's
    // revocation).
    const other = makeStore({ meta: { name: "other.png", mimeType: "image/png" }, getMeta: true });
    act(() => {
      rerender(
        <EditorProvider doc={doc} blobStore={other.store}>
          <Editor />
        </EditorProvider>
      );
    });
    await act(async () => {});
    await act(async () => {});

    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe(url(2));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });

  it("stands the missing stand over the initial read's transient rejection (the notify's recovery)", async () => {
    standObservers();
    standBelowFold();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:retry");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const { store, get } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});

    // The initial read (the band's entry) rejects transiently: no stand
    // stands over it, so the resolution stands the missing card (the
    // retry's stand) — the keep-last is a resolved stand's stand.
    get.mockImplementationOnce(async () => {
      throw new Error("the first read's stand is down");
    });
    enterBand();
    await act(async () => {});

    expect(image()).toBeNull();
    expect(placeholder()?.getAttribute("data-state")).toBe("missing");

    // The store's notify re-reads: the recovery stands the resolved figure.
    await act(async () => {
      await store.rename(IMAGE_ID, "pic2.png");
    });
    await act(async () => {});
    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe("blob:retry");
  });

  it("retries a deferred refresh that failed transiently over the next band's re-entry", async () => {
    standObservers();
    standBelowFold();
    const url = standUrls();
    const { store, get, getMeta } = makeStore({ meta: { name: "pic.png", mimeType: "image/png" }, getMeta: true });

    renderImage(store);
    await act(async () => {});
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    const firstSrc = url(1);

    // The block leaves the band; the store's change lands out of band — the
    // re-read defers (no head re-read, no bytes re-fetch).
    exitBand();
    await act(async () => {
      await store.rename(IMAGE_ID, "pic2.png");
    });
    await act(async () => {});
    expect(getMeta).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);

    // The re-entry's fresh read fails transiently: the last successful view
    // stands, and the deferral stays armed for the next re-entry.
    get.mockImplementationOnce(async () => {
      throw new Error("the transfer timed out");
    });
    enterBand();
    await act(async () => {});
    expect(getMeta).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(2);
    expect(placeholder()).toBeNull();
    expect(image()?.getAttribute("src")).toBe(firstSrc);

    // The next re-entry retries the deferred refresh and lands it in place.
    exitBand();
    enterBand();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(3);
    expect(image()?.getAttribute("src")).toBe(url(2));
    expect(placeholder()).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(firstSrc);
  });
});
