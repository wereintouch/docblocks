/** The PDF fullscreen zoom's state: the explicit scale (the css px per pdf
 * point; null stands the contain's fit — the page fills the container's
 * width or height) + the zoom step / fit-width / fit-height computations.
 * The page's size is read from the document (the async read settles before
 * the state's write), so the step stands the same scale the render's
 * effect computes. The read follows the shared failure path: a
 * cancellation stands no change, and a real failure reports to the parent
 * preview (its fallback unmounts the overlay) while the zoom keeps its
 * current value. */
import type { PDFDocumentProxy } from "pdfjs-dist";

import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { clamp } from "../shared/utils";
import { ZOOM_MAX, ZOOM_MIN } from "./constants";
import { standPdfPageFailure } from "./pdf-page-failure";
import type { PdfPageErrorHandler } from "./pdf-page-failure";

/** One page read's measurements: the page's natural size, the container's
 * size, and the contain's fit (the smaller of the two scales). */
type PageFitMeasure = {
  pageWidth: number;
  pageHeight: number;
  containerWidth: number;
  containerHeight: number;
  fit: number;
};

function usePdfZoom(
  pdfDocRef: RefObject<PDFDocumentProxy | null>,
  containerRef: RefObject<HTMLDivElement | null>,
  currentPage: number,
  onPageError: PdfPageErrorHandler
): {
  zoom: number | null;
  scale: number;
  setScale: (scale: number) => void;
  zoomBy: (factor: number) => void;
  fitWidth: () => void;
  fitHeight: () => void;
} {
  const [zoom, setZoom] = useState<number | null>(null);
  // The last effective scale (the zoom indicator's + the buttons' disabled
  // state).
  const [scale, setScale] = useState(1);
  // The hook's stand is current while it stays mounted: the overlay's close
  // (or the parent's fallback) tears it down, and a url switch swaps the
  // document out from under the still-mounted overlay. Either way an
  // in-flight page read's late settle stands no zoom change and no failure
  // at the replacement file.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // The shared page read: the compute stands the zoom's computation over
  // the measurements, the state stands the clamped result. The rejection
  // path stands inside (the caller's `void` carries no unhandled reject):
  // the read settles before the state's write, and a superseded page's
  // read simply stands the newer page's state.
  const applyPageMeasure = useCallback(
    async (compute: (measure: PageFitMeasure) => number): Promise<void> => {
      const pdf = pdfDocRef.current;
      const container = containerRef.current;
      if (pdf === null || container === null) return;
      const containerWidth = container.clientWidth;
      const containerHeight = container.clientHeight;
      if (containerWidth === 0 || containerHeight === 0) return;
      // The read's stand goes stale on the hook's teardown or on a
      // superseded document (a url switch's cleanup nulls the document
      // ref before the fresh load's).
      const isStale = (): boolean => !isMountedRef.current || pdfDocRef.current !== pdf;
      try {
        const page = await pdf.getPage(currentPage);
        if (isStale()) return;
        const pageViewport = page.getViewport({ scale: 1 });
        const fit = Math.min(containerWidth / pageViewport.width, containerHeight / pageViewport.height);
        const next = compute({
          pageWidth: pageViewport.width,
          pageHeight: pageViewport.height,
          containerWidth,
          containerHeight,
          fit,
        });
        setZoom(clamp(next, ZOOM_MIN, ZOOM_MAX));
      } catch (cause) {
        standPdfPageFailure(cause, { stale: isStale(), page: currentPage, onPageError });
      }
    },
    [pdfDocRef, containerRef, currentPage, onPageError]
  );

  const zoomBy = useCallback(
    (factor: number): void => {
      void applyPageMeasure((measure) => (zoom ?? measure.fit) * factor);
    },
    [applyPageMeasure, zoom]
  );
  // The fit-width's stand: the page's width fills the container's width
  // (the vertical overflow scrolls over the container's scroller).
  const fitWidth = useCallback((): void => {
    void applyPageMeasure((measure) => measure.containerWidth / measure.pageWidth);
  }, [applyPageMeasure]);
  // The fit-height's stand: the page's height fills the container's height
  // (the horizontal overflow scrolls over the container's scroller).
  const fitHeight = useCallback((): void => {
    void applyPageMeasure((measure) => measure.containerHeight / measure.pageHeight);
  }, [applyPageMeasure]);

  return { zoom, scale, setScale, zoomBy, fitWidth, fitHeight };
}

export { usePdfZoom };
