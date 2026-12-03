/**
 * The page-frame block's renderer: the inline window into the referenced
 * canvas frame's surface — the content's mirror (FrameWindowContent over
 * the window's offset; the box's background the canvas's own background +
 * the dot grid phase-aligned to the world's grid; the container's thin
 * rounded border), inlined in the page flow at
 * 1:1 (no fit/zoom controls — the v1 boundary). The canvas frame stands the
 * boundary only (a region marker) — this page block is the sole renderer
 * of the frame's content. The box's height is the
 * referenced frame's 1:1; a frame wider than the row is drawn uniformly
 * downscaled to the row's width (the WHOLE frame area stands — a clipped
 * window would hide the frame's edges), the 1:1 stand otherwise. The
 * reference is a weak
 * one: the absent / gone / surface-less reference stands the lenient
 * placeholder (the dangling stand — the render never throws). The
 * window's content is inert (the copies' pointer-transparent stand — the
 * interaction stands on the originals in the canvas mode) and re-renders
 * over the canvas's changes (the content's items read their own
 * snapshots — a surface child's geometry / attr change re-stands the copy
 * without the block's own re-render).
 */
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { useEffect, useMemo, useRef, useState } from "react";

import type { Block, BlockId, FrameBlock } from "docblocks-core";

import { effectiveGeometry, frameDotBackground, frameWindowOffset } from "../canvas/geometry";
import { useEditorContext } from "../editor-provider";
import { useBlock } from "../hooks";
import { Button } from "../shared/ui/Button";
import { Card, CardContent } from "../shared/ui/Card";
import { cn } from "../shared/ui/cn";
import { Maximize } from "../shared/ui/icons";
import { preventDefault } from "../shared/utils";
import { FramePageFullscreen } from "./FramePageFullscreen";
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
  return <FramePageWindow id={id} frameId={frameId} surfaceId={surfaceId} referenced={referenced} />;
}

/**
 * The window's box (the row's measurement + the offset / background's
 * derivation over the clipped width): a separate component so the
 * ResizeObserver's mount stand stands only over the window (the dangling's
 * placeholder never observes).
 */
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
  const [rowWidth, setRowWidth] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const el = rowRef.current;
    if (el === null) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) return;
      // The stable stand: the width's change re-renders, the observer's
      // own re-measure over an unchanged width stands no re-render.
      setRowWidth((prev) => (prev === entry.contentRect.width ? prev : entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The referenced frame's effective geometry (the committed box or the
  // default stand): the window's 1:1 center and span.
  const box = effectiveGeometry(referenced);
  // The fit's stand: a frame wider than the row is drawn uniformly
  // downscaled to the row's width (the whole frame area stands — the
  // frame's edges are never clipped), 1:1 otherwise.
  const scale = rowWidth > 0 && box.w > rowWidth ? rowWidth / box.w : 1;
  const winW = box.w * scale;
  const winH = box.h * scale;
  // The window's offset over the box (the frame's world origin at the
  // box-local point): the scaled inner keeps the frame's own coordinates.
  const offset = frameWindowOffset({ x: box.x, y: box.y, w: box.w, h: box.h });
  // The dot grid's phase over the box's world top-left (the canvas view's
  // grid's alignment — the scaled inner keeps the grid's step).
  const dotStyle = frameDotBackground(box.x - box.w / 2, box.y - box.h / 2);
  const title = referenced.attrs?.title ?? "";
  // The referenced frame's box stands out of its own page window
  // (excludedIds): a frame does not render its own boundary inside the
  // window it defines. The reference stands memoized (the window's copies'
  // CanvasItem memo over the stable reference — the row's re-measure's stand).
  const excludedIds = useMemo(() => [frameId], [frameId]);

  return (
    <div
      ref={rowRef}
      data-slot="docblocks/frame-page"
      data-block-type="frame"
      data-block-id={id}
      tabIndex={0}
      onMouseDown={preventDefault}
      // The island's boundary: the window's content (the clipped surface's
      // copy) is out of the page's editable flow.
      contentEditable={false}
      className="
        my-(--docblocks-block-spacing) outline-none
        focus-visible:outline-(length:--docblocks-canvas-selection-border-width) focus-visible:outline-offset-1
        focus-visible:outline-(--docblocks-canvas-selection-border-color) focus-visible:outline-dashed
      "
    >
      <div className="group relative mx-auto" style={{ width: winW }}>
        <div
          data-slot="docblocks/frame-page-window"
          role="img"
          aria-label={title !== "" ? t("page.windowTitle", { title }) : t("page.windowLabel")}
          className="relative overflow-hidden rounded-(--docblocks-radius)"
          style={{
            width: winW,
            height: winH,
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
        <div
          data-slot="docblocks/frame-page-menu"
          className={cn(
            "pointer-events-none absolute -top-9 right-0 z-20 flex items-center gap-0.5 rounded-(--docblocks-radius)",
            "p-0.5",
            "border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color)",
            "bg-(--docblocks-page-card-background) shadow-(--docblocks-formatbar-shadow)",
            // The hover / focus reveal (the image menu's idiom): invisible
            // and unclickable unless the window is hovered or the control
            // holds the keyboard focus.
            `
              opacity-0 transition-opacity
              group-focus-within:pointer-events-auto group-focus-within:opacity-100
              group-hover:pointer-events-auto group-hover:opacity-100
            `
          )}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-slot="docblocks/frame-page-maximize"
            aria-label={t("page.fullscreen")}
            title={t("page.fullscreenTitle")}
            className="size-7"
            onClick={() => setFullscreen(true)}
          >
            <Maximize className="size-4" />
          </Button>
        </div>
      </div>
      {fullscreen ? (
        <FramePageFullscreen
          label={title !== "" ? t("page.windowTitle", { title }) : t("page.windowLabel")}
          surfaceId={surfaceId}
          offset={offset}
          box={box}
          dotStyle={dotStyle}
          excludedIds={excludedIds}
          onClose={() => setFullscreen(false)}
        />
      ) : null}
    </div>
  );
}

export { FramePageBlock };
