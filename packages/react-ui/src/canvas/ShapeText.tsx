import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef } from "react";

import type { BlockId } from "docblocks-core";

import { SHAPE_FONT_STACKS, SHAPE_TEXT_DEFAULT_SIZE, textStyleOf } from "../canvas";
import { useEditorContext } from "../editor-provider";
import { useDarkTheme } from "../shared/dark-theme";
import { contrastTextOf } from "./canvas-color";
import { useCanvasTextEdit } from "./canvas-text-edit-context";
import type { ShapeBlockView } from "./geometry";
import { DEFAULT_CANVAS_ITEM_SIZE } from "./geometry";
import { LinkedLabel } from "./label-controls";

/** The shape's narrowed block view (the attrs stand). */
/** The shape's text padding (the figure's edge inset): the text wraps at
 * the figure's edges, so the box stands clear of them — the larger inset
 * for the non-rect figures (the text must stay inside the ellipse / the
 * diamond's inscribed box / the cylinder's caps / the cloud's bumps). */
const SHAPE_TEXT_PADDING: Record<string, { x: number; y: number }> = {
  rect: { x: 8, y: 8 },
  rounded: { x: 12, y: 8 },
  ellipse: { x: 0.2, y: 0.2 },
  diamond: { x: 0.25, y: 0.25 },
  cylinder: { x: 0.1, y: 0.18 },
  cloud: { x: 0.12, y: 0.15 },
};

/** The style attrs' inline mapping (the data, not theme — like the
 * canvas-text's font attrs): the weight x the slant of the `textStyle`,
 * the default's stand (the editor's sans, 16px, the center alignment).
 * The color's resolution: the explicit `textColor` stands (the data's
 * stand); otherwise the contrast over the effective fill (the dark's
 * computed's stand) — the black / white over the better WCAG's; the
 * non-hex's / the absent's fill stands the theme's foreground's
 * inheritance (the `undefined`'s stand). */
function shapeTextStyle(block: ShapeBlockView, w: number, h: number, isDark: boolean): CSSProperties {
  const attrs = block.attrs;
  const variant = attrs?.variant ?? "rect";
  const padding = SHAPE_TEXT_PADDING[variant] ?? { x: 8, y: 8 };
  const pxX = typeof padding.x === "number" && padding.x < 1 ? w * padding.x : padding.x;
  const pxY = typeof padding.y === "number" && padding.y < 1 ? h * padding.y : padding.y;
  const textStyle = textStyleOf(attrs?.textStyle);
  const textColor = attrs?.textColor ?? contrastTextOf(attrs?.fill, isDark) ?? undefined;
  return {
    fontFamily: attrs?.fontFamily !== undefined ? (SHAPE_FONT_STACKS[attrs.fontFamily] ?? attrs.fontFamily) : undefined,
    fontSize: attrs?.fontSize ?? SHAPE_TEXT_DEFAULT_SIZE,
    color: textColor,
    fontWeight: attrs?.bold ? 700 : textStyle.fontWeight,
    fontStyle: textStyle.fontStyle,
    textAlign: attrs?.textAlign ?? "center",
    padding: `${pxY}px ${pxX}px`,
    lineHeight: 1.2,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  };
}

/**
 * The shape's text overlay (the double-click's inline text): an
 * absolutely-positioned box inside the shape's
 * positioned wrapper (the figure's SVG stands under it), centered
 * vertically, wrapping at the figure's edges. The text is the `text`
 * attr (a plain string, the soft breaks as \n — the shape is not a text
 * block, so no runs / marks; the style is uniform per shape). The edit:
 * the double-click enters the inline edit (the contenteditable inner —
 * the canvas's editing-surface guard keeps it out of the canvas
 * sessions), the blur / the Escape commits (one `updateBlock` in one
 * transact — one undo step, one wire update); the empty commit clears
 * the text to the empty string (the textless stand).
 */
function ShapeText({ id, block, box }: { id: BlockId; block: ShapeBlockView; box?: { w: number; h: number } }) {
  const { doc } = useEditorContext();
  const textEdit = useCanvasTextEdit();
  const editing = textEdit !== null && textEdit.editingId === id;
  const innerRef = useRef<HTMLDivElement | null>(null);
  const committedRef = useRef(false);
  const commitText = () => commit(innerRef.current?.innerText ?? innerRef.current?.textContent ?? "");
  // The text box keeps its keys (no canvas / editor hotkeys while the
  // shape's text is in the edit).
  const onEditKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      innerRef.current?.blur();
    }
    event.stopPropagation();
  };
  const text = block.attrs?.text ?? "";
  // The figure's fill's themes' stand (the render-time's transform — the
  // text's contrast's resolution over the effective fill).
  const isDark = useDarkTheme();
  // The effective box (the resize preview's live box when in flight; the
  // committed geometry otherwise): the padding recomputes from it, so the
  // text overlay stands the figure's live edges (the preview's parity).
  const w = box?.w ?? block.geometry?.w ?? DEFAULT_CANVAS_ITEM_SIZE;
  const h = box?.h ?? block.geometry?.h ?? DEFAULT_CANVAS_ITEM_SIZE;

  // The edit's seed (the text stands the attr, not the DOM): the inner
  // stands the attr's text on entry (the browser's edit is the draft).
  useEffect(() => {
    if (!editing || innerRef.current === null) return;
    committedRef.current = false;
    innerRef.current.textContent = text;
    innerRef.current.focus();
    // The caret stands at the end (the append stand).
    const selection = window.getSelection();
    if (selection !== null) {
      const range = document.createRange();
      range.selectNodeContents(innerRef.current);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    // The seed runs on entry only (the attr change re-renders the read
    // form while editing — the draft stands).
  }, [editing]);

  const commit = (value: string) => {
    if (committedRef.current) return;
    committedRef.current = true;
    textEdit?.setEditingId(null);
    if (value === text) return;
    // The shape's concurrent deletion (the peer removed it): the block is
    // gone — the commit stands a no-op (the update over the detached block
    // would throw the typed error into the blur / key handler).
    if (doc.getBlock(id) === null) return;
    doc.transact(() => {
      doc.updateBlock(id, { text: value });
    });
  };

  const content: ReactNode = editing ? (
    <div
      ref={innerRef}
      contentEditable
      data-slot="docblocks/shape-text-edit"
      suppressContentEditableWarning
      // The edit's caret's line: the empty draft stands a visible line
      // (the firefox's empty contenteditable collapses to a zero height
      // before the first input's line box).
      className="min-h-[1em] w-full outline-none"
      onKeyDown={onEditKeyDown}
      // innerText maps the <br> soft breaks to \n (the read stand);
      // textContent is the jsdom fallback (innerText stands layout-only).
      onBlur={commitText}
    />
  ) : (
    <div className="w-full" data-slot="docblocks/shape-text">
      <LinkedLabel text={text} links={block.attrs?.textLinks} />
    </div>
  );
  // The overlay is always pointer-receiving (the dblclick's edit entry,
  // the text's hover): the canvas's press resolves the item through the
  // wrapper's data-slot (the overlay's press stands the same item —
  // closest, like the figure's). The edit keeps the pointer (the
  // contenteditable's editing-surface guard stands the canvas's
  // sessions off).
  return (
    <div
      // The full-size dblclick's TARGET (the figure's box; the inner
      // content div stands the text only — an empty text is a zero-height
      // box, the press would stand no target). The dblclick's entry
      // stands the canvas container's handler (the press's pointer
      // capture retargets the event to the container — the hit test
      // stands the shape). The contenteditable's editing-surface guard
      // keeps the entry's presses out of the canvas sessions.
      data-slot="docblocks/shape-text-target"
      className="absolute inset-0 flex items-center"
      style={shapeTextStyle(block, w, h, isDark)}
    >
      {content}
    </div>
  );
}

export { ShapeText };
