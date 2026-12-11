/** The PDF preview of one file block: fetch the resolved blob, render the
 * pages to a canvas via pdfjs-dist. The inline view stands the page over
 * the page row + the page controls' bar under the canvas; the fullscreen
 * mode opens the portal overlay (`PdfFullscreenOverlay` — the zoom bar,
 * the page navigation, the Escape / arrow keys / the close / the outside
 * click exit, the body's scroll lock). The page indicator's and the
 * scale's numbers stand a fixed width (the digit count's change must not
 * shift the buttons). The preview's chrome stands no text selection
 * (`select-none`): the page indicator's and the controls' text is not
 * document content, and a selection stood there would flag the block /
 * pull the format toolbar over a non-text range. A fetch, parse, page
 * read's or render's failure stands the error note over the current file's
 * fallback stands (the native viewer iframe of an embeddable url, the
 * download link beside it — or alone for the non-embeddable scheme — so a
 * browser that blocks the embedded viewer still has a viable fallback):
 * the failing page's stale bitmap clears, and a superseded render or a url
 * switch drops its late failure.
 */
import type { PDFPageProxy, RenderTask } from "pdfjs-dist";
import { useTranslation } from "react-i18next";

import { useCallback, useEffect, useRef, useState } from "react";

import type { PdfPreviewProps } from "../editor-provider";
import { cn } from "../shared/ui/cn";
import { LoaderCircle, Maximize, TriangleAlert } from "../shared/ui/icons";
import { isSafeDownloadHref } from "../shared/utils";
import { PdfFullscreenOverlay } from "./PdfFullscreenOverlay";
import { PdfPageControls } from "./PdfPageControls";
import { PDF_VIEWER_SANDBOX, isEmbeddablePdfUrl } from "./constants";
import { describePdfFailure, standPdfPageFailure } from "./pdf-page-failure";
import { usePdfDocument } from "./use-pdf-document";

/** Size the canvas's backing store to the page's natural size (the backing
 * store scales by the device pixel ratio for a crisp retina display) and
 * start the render to it. Returns the render task (the caller awaits its
 * promise + cancels it on teardown) without awaiting it, so the caller can
 * cancel the in-flight render before it completes. The caller must guard
 * the page read's late resolve before calling this: a superseded read must
 * not size or render the stale canvas. */
function renderSizedPageToCanvas(page: PDFPageProxy, canvas: HTMLCanvasElement): RenderTask {
  const ratio = window.devicePixelRatio || 1;
  const viewport = page.getViewport({ scale: ratio });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  canvas.style.width = `${Math.max(1, Math.floor(viewport.width / ratio))}px`;
  canvas.style.height = `${Math.max(1, Math.floor(viewport.height / ratio))}px`;
  return page.render({ canvas, viewport });
}

function PdfFirstPage({ id, blockType, url, name }: PdfPreviewProps) {
  const { t } = useTranslation("blocks");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { phase, error, currentPage, totalPages, prevPage, nextPage, pdfDocRef } = usePdfDocument(url);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // A page read's or render's failure at the current url (the load's own
  // failure stands the hook's error phase): the preview falls back to the
  // native viewer of the same file, naming the failing page.
  const [pageFailure, setPageFailure] = useState<{ page: number; message: string } | null>(null);
  const openFullscreen = useCallback((): void => setIsFullscreen(true), []);
  const closeFullscreen = useCallback((): void => setIsFullscreen(false), []);

  // A url switch stands a fresh load: the previous file's page failure
  // must not carry over.
  useEffect(() => {
    setPageFailure(null);
  }, [url]);

  const reportPageFailure = useCallback((pageNumber: number, cause: unknown): void => {
    setPageFailure({ page: pageNumber, message: describePdfFailure(cause) });
  }, []);

  // Render the current page to the inline canvas (on page / phase change).
  useEffect(() => {
    if (phase !== "ready") return;
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (pdf === null || canvas === null) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    const run = async (): Promise<void> => {
      try {
        const page = await pdf.getPage(currentPage);
        // A superseded page read's late SUCCESS must not size or render the
        // stale canvas: the teardown stands the guard.
        if (cancelled) return;
        renderTask = renderSizedPageToCanvas(page, canvas);
        await renderTask.promise;
      } catch (cause) {
        // The failure stands at the current url and page: the stale
        // bitmap clears and the preview falls back to the native viewer
        // of the same file.
        standPdfPageFailure(cause, { stale: cancelled, page: currentPage, canvas, onPageError: reportPageFailure });
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (renderTask !== null) renderTask.cancel();
    };
  }, [url, currentPage, phase, reportPageFailure]);

  if (phase === "error" || pageFailure !== null) {
    const isEmbeddable = isEmbeddablePdfUrl(url);
    const isDownloadable = isSafeDownloadHref(url);
    // The error note's text: the load's own failure stands the hook's
    // message, the failing page stands its own.
    const errorNote =
      phase === "error"
        ? t("code.pdfPreviewUnavailable", { error })
        : pageFailure !== null && t("code.pdfPageRenderFailed", { page: pageFailure.page, error: pageFailure.message });
    return (
      <div
        data-slot="docblocks/image-pdf-preview"
        data-block-id={id}
        data-block-type={blockType}
        data-phase={phase === "error" ? "error" : "page-error"}
        contentEditable={false}
        className="mx-0 my-(--docblocks-block-spacing) select-none"
      >
        <div
          data-slot="docblocks/image-pdf-error"
          className="
            mb-2 flex items-center gap-2 rounded-(--docblocks-radius) border-(length:--docblocks-table-border-width)
            border-(--docblocks-table-border-color) bg-(--muted) px-3 py-2 text-sm text-(--muted-foreground)
          "
        >
          <TriangleAlert className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{errorNote}</span>
        </div>
        {/* The native viewer stands the embeddable url; the download link
            stands beside it (or alone for the non-embeddable scheme) so a
            browser that blocks the embedded viewer still has a viable
            fallback for the current file. */}
        {isEmbeddable && (
          <iframe
            data-slot="docblocks/image-pdf"
            data-subtype="pdf"
            sandbox={PDF_VIEWER_SANDBOX}
            src={url}
            title={name}
            className="
              block aspect-video w-full rounded-(--docblocks-image-radius)
              border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) outline-none
            "
          />
        )}
        {isDownloadable ? (
          <a
            data-slot="docblocks/image-pdf-download"
            href={url}
            download={name}
            className={cn("text-sm underline underline-offset-2", isEmbeddable ? "mt-2 inline-block" : "inline-block")}
          >
            {name}
          </a>
        ) : !isEmbeddable ? (
          <span data-slot="docblocks/image-pdf-download" className="inline-block text-sm">
            {name}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-slot="docblocks/image-pdf-preview"
      data-block-id={id}
      data-block-type={blockType}
      data-phase={phase}
      className="relative mx-0 my-(--docblocks-block-spacing) flex flex-col items-center gap-2 select-none"
    >
      <div className="relative flex w-full justify-center">
        <canvas
          ref={canvasRef}
          data-slot="docblocks/image-pdf-canvas"
          className={cn(
            `
              block max-w-full rounded-(--docblocks-image-radius) border-(length:--docblocks-table-border-width)
              border-(--docblocks-table-border-color) bg-(--background)
            `,
            phase === "ready" ? "h-auto" : "hidden"
          )}
        />
        {phase === "loading" && (
          <div className="flex h-48 w-full items-center justify-center gap-2 text-sm text-(--muted-foreground)">
            <LoaderCircle className="size-4 animate-spin" />
            <span data-slot="docblocks/image-pdf-loading">{t("code.pdfLoading")}</span>
          </div>
        )}
      </div>
      {phase === "ready" && (
        <PdfPageControls
          currentPage={currentPage}
          totalPages={totalPages}
          onPrevPage={prevPage}
          onNextPage={nextPage}
          actionSlot="docblocks/image-pdf-fullscreen"
          actionLabel={t("code.pdfFullscreen")}
          actionIcon={Maximize}
          onAction={openFullscreen}
        />
      )}
      {isFullscreen && (
        <PdfFullscreenOverlay
          pdfDocRef={pdfDocRef}
          phase={phase}
          currentPage={currentPage}
          totalPages={totalPages}
          prevPage={prevPage}
          nextPage={nextPage}
          onPageError={reportPageFailure}
          onClose={closeFullscreen}
        />
      )}
    </div>
  );
}

export { PdfFirstPage };
