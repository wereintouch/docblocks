/**
 * The frame's own box (the unscaled world coordinates) over the window's
 * scale: the dot grid and the content shrink together, so the copy keeps
 * the frame's world coordinates in both the inline window and the
 * fullscreen's expansion.
 */
import type { CSSProperties } from "react";

import type { BlockId } from "docblocks-core";

import { FrameWindowContent } from "../canvas/FrameWindowContent";

function FrameWindowSurface({
  surfaceId,
  offset,
  box,
  dotStyle,
  excludedIds,
  scale,
}: {
  surfaceId: BlockId;
  offset: { left: number; top: number };
  box: { w: number; h: number };
  dotStyle: CSSProperties;
  excludedIds: readonly BlockId[];
  scale: number;
}) {
  return (
    <div
      className="absolute top-0 left-0 origin-top-left"
      style={{
        width: box.w,
        height: box.h,
        backgroundColor: "var(--docblocks-canvas-background)",
        ...dotStyle,
        transform: scale === 1 ? undefined : `scale(${scale})`,
      }}
    >
      <FrameWindowContent
        surfaceId={surfaceId}
        offset={offset}
        // The page-frame block's stand: the referenced frame does not
        // render its own box inside its own page window (excludedIds).
        excludedIds={excludedIds}
      />
    </div>
  );
}

export { FrameWindowSurface };
