/**
 * The media fullscreen's overlay (the image and the page-frame's expanded
 * stand): the body portal over the fixed backdrop — the close button, the
 * Escape key, and the background's click (the surface outside the content)
 * close it, and the body's scroll is locked while it stands (a wheel over
 * the fixed surface would otherwise scroll the page behind). The content's
 * size is the caller's: the overlay frames it only.
 */
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { useEffect } from "react";
import type { ReactNode } from "react";

import { X } from "../shared/ui/icons";

interface MediaFullscreenOverlayProps {
  /** The dialog's accessible name (the media's own label). */
  label: string;
  onClose: () => void;
  children: ReactNode;
}

function MediaFullscreenOverlay({ label, onClose, children }: MediaFullscreenOverlayProps) {
  const { t } = useTranslation("common");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const body = document.body;
    const previous = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previous;
    };
  }, []);

  return createPortal(
    <div
      data-slot="docblocks/media-fullscreen-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--background)"
      onClick={(event) => {
        // The content's own clicks (the media, the frame's box) stand as
        // the content's; only the backdrop closes.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        data-slot="docblocks/media-fullscreen-close"
        onClick={onClose}
        aria-label={t("close")}
        className="
          absolute top-4 right-4 flex size-8 items-center justify-center rounded-md text-(--foreground)
          transition-colors
          hover:bg-(--accent)
        "
      >
        <X className="size-5" />
      </button>
      {children}
    </div>,
    document.body
  );
}

export { MediaFullscreenOverlay };
