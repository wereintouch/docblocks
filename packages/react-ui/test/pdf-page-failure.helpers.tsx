// Shared stubs and fixtures for the PdfFirstPage failure tests: a fake
// pdf.js page, a `getDocument` stand, fetch and container-size stubs, an
// unhandled-rejection collector and the preview render fixture.
import { render } from "@testing-library/react";
import { vi } from "vitest";

import { act } from "react";

import { DocblocksI18nProvider } from "../src/i18n";
import { PdfFirstPage } from "../src/pdf/index";

// The fullscreen overlay observes its container's size; jsdom ships no
// ResizeObserver.
class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;

/** A fake pdf.js page: a natural letter size and a render task whose
 * cancel resolves the promise (the real task settles on cancel). */
function fakePage(): {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(): { promise: Promise<void>; cancel: () => void };
} {
  return {
    getViewport: ({ scale }) => ({ width: 612 * scale, height: 792 * scale }),
    render: () => {
      let settle!: () => void;
      const promise = new Promise<void>((resolve) => {
        settle = resolve;
      });
      return { promise, cancel: settle };
    },
  };
}

/** Stub `getDocument` over a fake two-page document: `getPage`'s stand
 * decides the outcome per page. `mocks` carries the `getDocument` fn from
 * the test file's hoisted mock. */
function stubDocument(
  mocks: { getDocument: ReturnType<typeof vi.fn> },
  getPage: (page: number) => Promise<ReturnType<typeof fakePage>>
): void {
  mocks.getDocument.mockImplementation(() => ({
    promise: Promise.resolve({ numPages: 2, getPage }),
    destroy: () => Promise.resolve(),
  }));
}

/** A fetch stand: every url resolves a valid-looking PDF payload. */
function stubFetchOk(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]), { status: 200 }))
  );
}

/** Stand the container's measurable size (the fullscreen overlay's render
 * skips a zero-size container). */
function stubContainerSize(): void {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
}

/** Drain the timers and return the unhandled rejections the run left
 * behind: a floating rejection (a page read's or the zoom's) surfaces
 * here and fails the assertion. */
async function collectUnhandledRejections(): Promise<unknown[]> {
  const seen: unknown[] = [];
  const onRejected = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on("unhandledRejection", onRejected);
  try {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  } finally {
    process.off("unhandledRejection", onRejected);
  }
  return seen;
}

function renderPreview(url: string): { rerender: (ui: React.ReactElement) => void } {
  return render(
    <DocblocksI18nProvider locale="en">
      <PdfFirstPage id="b1" blockType="file" url={url} name="doc.pdf" />
    </DocblocksI18nProvider>
  );
}

export { collectUnhandledRejections, fakePage, renderPreview, stubContainerSize, stubDocument, stubFetchOk };
