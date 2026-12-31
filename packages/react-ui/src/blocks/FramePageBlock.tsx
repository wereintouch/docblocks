/** A scrollable, inert mirror of a canvas frame with zoom local to the page block. */
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { useMemo, useState } from "react";

import type { Block, BlockId, FrameBlock } from "docblocks-core";

import { effectiveGeometry, frameDotBackground, frameWindowOffset } from "../canvas/geometry";
import { useEditorContext } from "../editor-provider";
import { useBlock } from "../hooks";
import { Card, CardContent } from "../shared/ui/Card";
import { FramePageFullscreen } from "./FramePageFullscreen";
import { FRAME_PAGE_DEFAULT_ZOOM_PERCENT, FramePageMenu } from "./FramePageMenu";
import { FrameWindowSurface } from "./FrameWindowSurface";

/**
 * The referenced frame's surface: the root's child whose children hold the
 * frame (the frame is a surface's direct child; the store's snapshot
 * carries no parent, so the derivation walks the root's children over the
 * surfaces' children — the O(root's children x children) stand). The
 * selector's primitive result memoizes it: the re-render stands only over
 * a surface change (the derivation re-runs on every store change, the
 * result comparison bails while it stands).
 */
function surfaceOfFrame(
  rootChildren: readonly BlockId[],
  blocks: Readonly<Record<BlockId, Block>>,
  frameId: BlockId
): BlockId | null {
  for (const childId of rootChildren) {
    const child = blocks[childId];
    if (child === undefined || child.type !== "surface") continue;
    if ((child.children ?? []).includes(frameId)) return childId;
  }
  return null;
}

function FramePageBlock({ id }: { id: BlockId }) {
  const { t } = useTranslation("frame");
  const { store } = useEditorContext();
  const block = useBlock(id);
  // The weak reference (the absent / empty stand is the dangling's
  // placeholder; the empty id's map read stands undefined stably).
  const frameId = block !== undefined && block.type === "frame" ? (block.attrs?.frameId ?? "") : "";
  const referenced = useBlock(frameId);
  const surfaceId = useStore(store, (state) =>
    frameId === "" ? null : surfaceOfFrame(state.rootChildren, state.blocks, frameId)
  );

  // The lenient dangling stand (the reference is absent, the frame is
  // gone — or stands under no surface: the invalid context's lenient
  // posture): the placeholder, never a throw.
  if (frameId === "" || referenced === undefined || referenced.type !== "frame" || surfaceId === null) {
    return (
      <Card
        data-slot="docblocks/frame-page-missing"
        data-block-type="frame"
        data-block-id={id}
        contentEditable={false}
        className="
          mx-0 my-(--docblocks-block-spacing) rounded-(--docblocks-radius)
          border-(length:--docblocks-table-border-width) border-dashed border-(--docblocks-table-border-color)
          outline-none
        "
      >
        <CardContent className="flex items-center justify-center text-sm text-muted-foreground">
          {t("page.missing")}
        </CardContent>
      </Card>
    );
  }
  return <FramePageWindow key={frameId} id={id} frameId={frameId} surfaceId={surfaceId} referenced={referenced} />;
}

function FramePageWindow({
  id,
  frameId,
  surfaceId,
  referenced,
}: {
  id: BlockId;
  frameId: BlockId;
  surfaceId: BlockId;
  referenced: FrameBlock;
}) {
  const { t } = useTranslation("frame");
  const [zoomPercent, setZoomPercent] = useState(FRAME_PAGE_DEFAULT_ZOOM_PERCENT);
  const [fullscreen, setFullscreen] = useState(false);
  const openFullscreen = () => setFullscreen(true);
  const closeFullscreen = () => setFullscreen(false);

  const box = effectiveGeometry(referenced);
  const scale = zoomPercent / FRAME_PAGE_DEFAULT_ZOOM_PERCENT;
  const width = box.w * scale;
  const height = box.h * scale;
  const offset = frameWindowOffset(box);
  const dotStyle = frameDotBackground(box.x - box.w / 2, box.y - box.h / 2);
  const title = referenced.attrs?.title ?? "";
  const label = title !== "" ? t("page.windowTitle", { title }) : t("page.windowLabel");
  const excludedIds = useMemo(() => [frameId], [frameId]);

  return (
    <div
      data-slot="docblocks/frame-page"
      data-block-type="frame"
      data-block-id={id}
      contentEditable={false}
      className="my-(--docblocks-block-spacing)"
    >
      <div className="group/frame relative mx-auto max-w-full min-w-[min(100%,9rem)]" style={{ width }}>
        <div
          data-slot="docblocks/frame-page-window"
          role="region"
          aria-label={label}
          tabIndex={0}
          className="
            relative mx-auto max-h-[min(60dvh,32rem)] max-w-full overflow-auto rounded-(--docblocks-radius)
            ring-(length:--docblocks-canvas-group-border-width) ring-(--docblocks-canvas-group-border-color)
            outline-none
            focus-visible:outline-(length:--docblocks-canvas-selection-border-width) focus-visible:outline-offset-1
            focus-visible:outline-(--docblocks-canvas-selection-border-color) focus-visible:outline-dashed
          "
          style={{ width }}
        >
          {/* Transforms can enlarge scroll overflow but cannot shrink it. Clip the mirrored
              surface to an explicitly scaled box so scrolling ends at the frame's edges. */}
          <div className="relative overflow-clip" style={{ width, height }} inert>
            <FrameWindowSurface
              surfaceId={surfaceId}
              offset={offset}
              box={box}
              dotStyle={dotStyle}
              excludedIds={excludedIds}
              scale={scale}
            />
          </div>
        </div>
        <FramePageMenu zoomPercent={zoomPercent} onZoomChange={setZoomPercent} onMaximize={openFullscreen} />
      </div>
      {fullscreen && (
        <FramePageFullscreen
          label={label}
          surfaceId={surfaceId}
          offset={offset}
          box={box}
          dotStyle={dotStyle}
          excludedIds={excludedIds}
          onClose={closeFullscreen}
        />
      )}
    </div>
  );
}

export { FramePageBlock };
