// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { DocblocksI18nProvider } from "../src/i18n";
import { PdfFirstPage } from "../src/pdf/index";
import {
  collectUnhandledRejections,
  fakePage,
  renderPreview,
  stubContainerSize,
  stubDocument,
  stubFetchOk,
} from "./pdf-page-failure.helpers";

// The pdfjs stand: the module's surface the preview touches (the document
// factory, the worker options, the cancellation's class). The document's
// behavior stands per-test through `getDocument`'s implementation.
const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
}));

vi.mock("pdfjs-dist", () => ({
  RenderingCancelledException: class RenderingCancelledException extends Error {
    constructor() {
      super("Rendering is cancelled.");
      this.name = "RenderingCancelledException";
    }
  },
  GlobalWorkerOptions: {},
  getDocument: mocks.getDocument,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PdfFirstPage page-read failure (the ./pdf subpath)", () => {
  it("falls back to the current file's native viewer when the next page's read fails inline", async () => {
    stubFetchOk();
    stubDocument(mocks, (page) =>
      page === 2 ? Promise.reject(new Error("Page 2 is corrupt.")) : Promise.resolve(fakePage())
    );

    renderPreview("https://a.test/doc.pdf");

    fireEvent.click(await screen.findByLabelText("Next page"));

    await screen.findByText(/PDF preview failed on page 2/);
    const frame = document.querySelector<HTMLIFrameElement>("iframe[data-slot='docblocks/image-pdf']");
    expect(frame).not.toBeNull();
    // The fallback passes the current file itself...
    expect(frame!.getAttribute("src")).toBe("https://a.test/doc.pdf");
    // ...and the failing page's stale bitmap is gone: the canvas unmounts
    // under the fallback.
    expect(document.querySelector("[data-slot='docblocks/image-pdf-canvas']")).toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("recovers from a fullscreen page read failure without an unhandled rejection", async () => {
    stubFetchOk();
    stubDocument(mocks, (page) =>
      page === 2 ? Promise.reject(new Error("The worker died.")) : Promise.resolve(fakePage())
    );
    stubContainerSize();

    renderPreview("https://a.test/doc.pdf");
    fireEvent.click(await screen.findByLabelText("Expand to fullscreen"));

    const overlay = await screen.findByRole("dialog");
    fireEvent.click(within(overlay).getByLabelText("Next page"));

    await screen.findByText(/PDF preview failed on page 2/);
    // The overlay unmounts under the parent's fallback...
    expect(document.querySelector("[data-slot='docblocks/image-pdf-fullscreen-overlay']")).toBeNull();
    expect(document.querySelector("iframe[data-slot='docblocks/image-pdf']")).not.toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("recovers from a fullscreen zoom's failed page read without an unhandled rejection", async () => {
    stubFetchOk();
    let failPageReads = false;
    stubDocument(mocks, () =>
      failPageReads ? Promise.reject(new Error("The worker died.")) : Promise.resolve(fakePage())
    );
    stubContainerSize();

    renderPreview("https://a.test/doc.pdf");
    fireEvent.click(await screen.findByLabelText("Expand to fullscreen"));
    const overlay = await screen.findByRole("dialog");

    // The overlay shows page 1; the zoom's page read fails on demand.
    failPageReads = true;
    fireEvent.click(within(overlay).getByLabelText("Zoom in"));

    await screen.findByText(/PDF preview failed on page 1/);
    expect(document.querySelector("[data-slot='docblocks/image-pdf-fullscreen-overlay']")).toBeNull();
    expect(document.querySelector("iframe[data-slot='docblocks/image-pdf']")).not.toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("drops a superseded url's late page failure", async () => {
    let rejectStaleRead: ((reason: unknown) => void) | undefined;
    const staleRead = new Promise<ReturnType<typeof fakePage>>((_resolve, reject) => {
      rejectStaleRead = reject;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url === "https://b.test/doc.pdf") return new Promise<Response>(() => {});
        return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
      })
    );
    stubDocument(mocks, () => staleRead);

    const { rerender } = renderPreview("https://a.test/doc.pdf");
    await screen.findByLabelText("Next page");

    rerender(
      <DocblocksI18nProvider locale="en">
        <PdfFirstPage id="b1" blockType="file" url="https://b.test/doc.pdf" name="doc.pdf" />
      </DocblocksI18nProvider>
    );
    await screen.findByText(/loading preview/i);

    await act(async () => {
      rejectStaleRead!(new Error("The stale url's page failed."));
    });

    // The new preview completes its load; the stale url's late failure
    // produces no error and no fallback.
    expect(screen.queryByText(/PDF preview failed/)).toBeNull();
    expect(screen.queryByText(/PDF preview unavailable/)).toBeNull();
    expect(document.querySelector("iframe[data-slot='docblocks/image-pdf']")).toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("drops a superseded page read's late success without sizing or rendering the stale canvas", async () => {
    stubFetchOk();
    let resolveStalePage!: (page: ReturnType<typeof fakePage>) => void;
    const stalePageRead = new Promise<ReturnType<typeof fakePage>>((resolve) => {
      resolveStalePage = resolve;
    });
    stubDocument(mocks, (page) => (page === 2 ? stalePageRead : Promise.resolve(fakePage())));

    renderPreview("https://a.test/doc.pdf");
    await screen.findByLabelText("Next page");

    // The next page's read stays pending; a page switch back supersedes
    // it, and its late SUCCESS must not size or render the stale canvas.
    fireEvent.click(screen.getByLabelText("Next page"));
    fireEvent.click(screen.getByLabelText("Previous page"));

    const stalePage = fakePage();
    const renderSpy = vi.spyOn(stalePage, "render");
    await act(async () => {
      resolveStalePage(stalePage);
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(renderSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/PDF preview failed/)).toBeNull();
    // The current page 1 still shows its canvas.
    expect(document.querySelector("[data-slot='docblocks/image-pdf-canvas']")).not.toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("drops a closed overlay's late zoom failure", async () => {
    stubFetchOk();
    let rejectZoomRead: ((reason: unknown) => void) | undefined;
    let armZoomGate = false;
    const zoomRead = new Promise<ReturnType<typeof fakePage>>((_resolve, reject) => {
      rejectZoomRead = reject;
    });
    stubDocument(mocks, () => (armZoomGate ? zoomRead : Promise.resolve(fakePage())));
    stubContainerSize();

    renderPreview("https://a.test/doc.pdf");
    fireEvent.click(await screen.findByLabelText("Expand to fullscreen"));
    const overlay = await screen.findByRole("dialog");

    // The zoom's page read stays pending; the overlay's close supersedes it.
    armZoomGate = true;
    fireEvent.click(within(overlay).getByLabelText("Zoom in"));
    fireEvent.click(overlay.querySelector("[data-slot='docblocks/image-pdf-fullscreen-close']")!);

    await act(async () => {
      rejectZoomRead!(new Error("The closed overlay's zoom failed."));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    // The late zoom rejection produces no failure over the preview and no
    // fallback.
    expect(screen.queryByText(/PDF preview failed/)).toBeNull();
    expect(document.querySelector("iframe[data-slot='docblocks/image-pdf']")).toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("drops a superseded document's late zoom failure over the replacement file", async () => {
    let rejectZoomRead: ((reason: unknown) => void) | undefined;
    let armZoomGate = false;
    const zoomRead = new Promise<ReturnType<typeof fakePage>>((_resolve, reject) => {
      rejectZoomRead = reject;
    });
    stubDocument(mocks, () => (armZoomGate ? zoomRead : Promise.resolve(fakePage())));
    stubContainerSize();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url === "https://b.test/doc.pdf") return new Promise<Response>(() => {});
        return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
      })
    );

    const { rerender } = renderPreview("https://a.test/doc.pdf");
    fireEvent.click(await screen.findByLabelText("Expand to fullscreen"));
    const overlay = await screen.findByRole("dialog");

    // The zoom's page read stays pending; a url switch swaps the document
    // out from under the still-mounted overlay.
    armZoomGate = true;
    fireEvent.click(within(overlay).getByLabelText("Zoom in"));
    rerender(
      <DocblocksI18nProvider locale="en">
        <PdfFirstPage id="b1" blockType="file" url="https://b.test/doc.pdf" name="doc.pdf" />
      </DocblocksI18nProvider>
    );
    await screen.findByText(/loading preview/i);

    await act(async () => {
      rejectZoomRead!(new Error("The superseded document's zoom failed."));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    // The late zoom rejection produces no failure over the replacement file.
    expect(screen.queryByText(/PDF preview failed/)).toBeNull();
    expect(screen.queryByText(/PDF preview unavailable/)).toBeNull();
    expect(document.querySelector("iframe[data-slot='docblocks/image-pdf']")).toBeNull();
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("offers the current file's download link beside the native viewer on a page failure", async () => {
    stubFetchOk();
    stubDocument(mocks, (page) =>
      page === 2 ? Promise.reject(new Error("The worker died.")) : Promise.resolve(fakePage())
    );

    renderPreview("https://a.test/doc.pdf");
    fireEvent.click(await screen.findByLabelText("Next page"));

    await screen.findByText(/PDF preview failed on page 2/);
    const frame = document.querySelector<HTMLIFrameElement>("iframe[data-slot='docblocks/image-pdf']");
    expect(frame).not.toBeNull();
    // A browser that blocks the embedded viewer still has a viable
    // fallback: the download link of the same file.
    const link = document.querySelector<HTMLAnchorElement>("a[data-slot='docblocks/image-pdf-download']");
    expect(link).not.toBeNull();
    expect(link!.getAttribute("href")).toBe("https://a.test/doc.pdf");
    expect(link!.getAttribute("download")).toBe("doc.pdf");
    expect(await collectUnhandledRejections()).toEqual([]);
  });

  it("offers the current file's download link beside the native viewer on a load failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 }))
    );

    renderPreview("https://a.test/doc.pdf");

    await screen.findByText(/PDF preview unavailable/);
    const frame = document.querySelector<HTMLIFrameElement>("iframe[data-slot='docblocks/image-pdf']");
    expect(frame).not.toBeNull();
    const link = document.querySelector<HTMLAnchorElement>("a[data-slot='docblocks/image-pdf-download']");
    expect(link).not.toBeNull();
    expect(link!.getAttribute("href")).toBe("https://a.test/doc.pdf");
    expect(await collectUnhandledRejections()).toEqual([]);
  });
});
