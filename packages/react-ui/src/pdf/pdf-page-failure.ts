/** The shared stand of a PDF page read's or render's failure: the inline
 * preview, the fullscreen overlay and the zoom's page read classify a
 * failure the same way — a cancellation stands no user-visible failure,
 * and a real failure clears the stale canvas and reaches the preview's
 * native-viewer fallback of the current file. */
import { RenderingCancelledException } from "pdfjs-dist";

/** The page failure's report: the parent preview stands the failure at
 * the current page and switches to the fallback. */
type PdfPageErrorHandler = (pageNumber: number, cause: unknown) => void;

/** Whether the failure stands a cancellation rather than a real error:
 * the component's teardown, a superseded render's cancel, or an aborted
 * operation. A cancelled operation stands no failure. */
function isPdfRenderCancellation(cause: unknown): boolean {
  return cause instanceof RenderingCancelledException || (cause instanceof DOMException && cause.name === "AbortError");
}

/** The technical failure message: the localized note stands it as the
 * cause's parameter. */
function describePdfFailure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Wipe the canvas's backing store: the failed page must not leave the
 * previous page's bitmap standing in its place. */
function clearPdfCanvas(canvas: HTMLCanvasElement | null): void {
  if (canvas === null) return;
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}

/** The stand of a page read's or render's failure: the stale flag stands
 * a superseded operation (a teardown, a replaced render, a replaced
 * document), the canvas the failed stand's backing store. */
type PdfFailureStand = {
  stale: boolean;
  page: number;
  canvas?: HTMLCanvasElement | null;
  onPageError: PdfPageErrorHandler;
};

/** Stand a page read's or render's failure the shared way: a cancellation
 * or a superseded operation stands no user-visible failure; a real failure
 * clears the failed stand's stale canvas (when it holds one) and reports to
 * the parent preview (its fallback unmounts the stale canvas and the
 * fullscreen overlay). */
function standPdfPageFailure(cause: unknown, stand: PdfFailureStand): void {
  if (stand.stale || isPdfRenderCancellation(cause)) return;
  clearPdfCanvas(stand.canvas ?? null);
  stand.onPageError(stand.page, cause);
}

export { clearPdfCanvas, describePdfFailure, isPdfRenderCancellation, standPdfPageFailure };
export type { PdfFailureStand, PdfPageErrorHandler };
