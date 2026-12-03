/**
 * The page-frame's fullscreen's window: the same frame's box as the inline
 * window, contain-fitted into the viewport's 80% share (both down- and
 * up-scaled, the proportions kept) over the media overlay's portal. The
 * content stays inert (the window's copies' stand) — the expansion is a
 * view state, never a doc write.
 */
import type { CSSProperties } from "react";

import type { BlockId } from "docblocks-core";

import { useViewportSize } from "../shared/hooks/use-viewport-size";
import type { ViewportSize } from "../shared/hooks/use-viewport-size";
import { FrameWindowSurface } from "./FrameWindowSurface";
import { MediaFullscreenOverlay } from "./MediaFullscreenOverlay";

/** The fullscreen's viewport share: the frame's whole box stands inside
 *  the 80% viewport's box, the proportions kept. */
const FULLSCREEN_VIEWPORT_SHARE = 0.8;

/** The fullscreen's contain fit over the viewport's share (a zero-sized
 *  viewport — SSR — stands the 1:1). */
function fullscreenScale(box: { w: number; h: number }, viewport: ViewportSize): number {
  if (box.w <= 0 || box.h <= 0 || viewport.width === 0 || viewport.height === 0) return 1;
  return Math.min(
    (FULLSCREEN_VIEWPORT_SHARE * viewport.width) / box.w,
    (FULLSCREEN_VIEWPORT_SHARE * viewport.height) / box.h
  );
}

interface FramePageFullscreenProps {
  label: string;
  surfaceId: BlockId;
  offset: { left: number; top: number };
  box: { w: number; h: number };
  dotStyle: CSSProperties;
  excludedIds: readonly BlockId[];
  onClose: () => void;
}

function FramePageFullscreen({
  label,
  surfaceId,
  offset,
  box,
  dotStyle,
  excludedIds,
  onClose,
}: FramePageFullscreenProps) {
  const viewport = useViewportSize();
  const scale = fullscreenScale(box, viewport);
  return (
    <MediaFullscreenOverlay label={label} onClose={onClose}>
      <div
        data-slot="docblocks/frame-page-fullscreen"
        role="img"
        aria-label={label}
        className="relative overflow-hidden rounded-(--docblocks-radius)"
        style={{
          width: box.w * scale,
          height: box.h * scale,
          boxShadow:
            "inset 0 0 0 var(--docblocks-canvas-group-border-width) var(--docblocks-canvas-group-border-color)",
        }}
      >
        <FrameWindowSurface
          surfaceId={surfaceId}
          offset={offset}
          box={box}
          dotStyle={dotStyle}
          excludedIds={excludedIds}
          scale={scale}
        />
      </div>
    </MediaFullscreenOverlay>
  );
}

export { FramePageFullscreen };
