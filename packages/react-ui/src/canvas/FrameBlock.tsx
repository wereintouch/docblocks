/**
 * The canvas frame's renderer: the frame's boundary — the rectangle that
 * defines the region the page-frame block renders. The CanvasItem's wrapper
 * carries the geometry + the selection + the move/resize preview; the box
 * stands the container's thin rounded resting border over the canvas's own
 * background. The frame renders the
 * boundary only — no content copy: the canvas's own figures stand behind the
 * transparent box (the canvas frame is a region marker, not a window), and
 * the content's mirror (the surface's children clipped to the frame's
 * region) stands on the page-frame block's side (FramePageBlock). The
 * interior is pointer-transparent (the figures under the box stand their
 * own press); the border's wide hit band and the title chip are the frame's
 * press targets (they select the frame + start the move, the container's
 * idiom). The frame's title chip stands over the shared CanvasTitleChip.
 */
import { useTranslation } from "react-i18next";

import type { CSSProperties } from "react";

import type { BlockId } from "docblocks-core";

import { PlaceholderBlock } from "../blocks/PlaceholderBlock";
import { useBlock } from "../hooks";
import { useBlockContext } from "../shared/providers/block-context";
import { CanvasTitleChip } from "./CanvasTitleChip";
import { BORDER_HIT_PX } from "./canvas-view/canvas-hit-config";

function FrameBlock({
  id,
  selected = false,
  chipMode,
}: {
  id: BlockId;
  selected?: boolean;
  /** The in-item chip's stand: `"hidden"` over the canvas view (the chip
   *  stands in the screen layer — the occlusion-free stand), `"inert"`
   *  over the page frame's window mirror (the chip renders, the pointer
   *  stands off); absent stands the interactive in-item chip. */
  chipMode?: "inert" | "hidden";
}) {
  const { t } = useTranslation("canvas");
  const { parentType } = useBlockContext();
  const block = useBlock(id);
  if (parentType !== "surface" || block === undefined || block.type !== "frame") {
    // The page context (the page-frame block's window is the page's stand)
    // and the gone block: the lenient placeholder.
    return <PlaceholderBlock type="frame" />;
  }
  const boxStyle: CSSProperties = {
    // The resting boundary's thin rounded border. The box is transparent: the
    // canvas's own figures stand behind it (the frame is a region marker,
    // not a window's content).
    boxShadow: selected
      ? undefined
      : "inset 0 0 0 var(--docblocks-canvas-group-border-width) var(--docblocks-canvas-group-border-color)",
  };
  // The border's wide hit band's half (px): each of the four strips stands
  // the edge straddled (the half in, the half out).
  const HIT_HALF = BORDER_HIT_PX / 2;
  return (
    <div data-slot="docblocks/frame" data-block-id={id} className="pointer-events-none h-full w-full">
      {/* The resting visual border:
          pointer-TRANSPARENT — the interior stands the figures' press (a
          full-box hit band would shield the figures under the frame). */}
      <div
        data-slot="docblocks/frame-boundary"
        className="absolute inset-0 rounded-(--docblocks-radius)"
        style={boxStyle}
      />
      {/* The border's wide hit bands (the press target — the ring ONLY, the
          interior stays pointer-transparent so the figures under the frame
          stand their own press): four transparent strips, each straddling
          one edge. */}
      <div
        data-slot="docblocks/frame-border"
        style={{
          pointerEvents: "auto",
          cursor: "default",
          position: "absolute",
          left: -HIT_HALF,
          right: -HIT_HALF,
          top: -HIT_HALF,
          height: BORDER_HIT_PX,
        }}
      />
      <div
        data-slot="docblocks/frame-border"
        style={{
          pointerEvents: "auto",
          cursor: "default",
          position: "absolute",
          left: -HIT_HALF,
          right: -HIT_HALF,
          bottom: -HIT_HALF,
          height: BORDER_HIT_PX,
        }}
      />
      <div
        data-slot="docblocks/frame-border"
        style={{
          pointerEvents: "auto",
          cursor: "default",
          position: "absolute",
          top: -HIT_HALF,
          bottom: -HIT_HALF,
          left: -HIT_HALF,
          width: BORDER_HIT_PX,
        }}
      />
      <div
        data-slot="docblocks/frame-border"
        style={{
          pointerEvents: "auto",
          cursor: "default",
          position: "absolute",
          top: -HIT_HALF,
          bottom: -HIT_HALF,
          right: -HIT_HALF,
          width: BORDER_HIT_PX,
        }}
      />
      {chipMode !== "hidden" && (
        <CanvasTitleChip
          id={id}
          title={block.attrs?.title ?? ""}
          selected={selected}
          slot="frame"
          ariaLabel={t("titleChip.frameTitle")}
          restBorderColor="var(--docblocks-canvas-group-border-color)"
          interactive={chipMode !== "inert"}
        />
      )}
    </div>
  );
}

export { FrameBlock };
