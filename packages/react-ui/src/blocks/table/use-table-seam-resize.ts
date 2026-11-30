/** The table's column-seam resize: the seam's press + drag (the live
 * preview overrides the dragged column's width — no wire traffic until the
 * release commits the width), the release (the clamped width commits when
 * it changed — one transact, one undo step; a 0 px drag stands a no-op), and
 * the cancel. The commit stands the table's final widths over the whole
 * column set: an equal-value set is a zero-byte no-op (a width-set table
 * writes only the changed column), and a widthless table (the auto-sizing's
 * stand) materializes the full layout over the first gesture. The preview's
 * state stands in the hook (the view's read of
 * the dragged column's width). */
import { useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";

import type { BlockId, Doc } from "docblocks-core";

import { MIN_COLUMN_WIDTH, RESIZE_KEY_STEP_PX } from "./constants";
import type { ColumnResizeSession } from "./models";
import { clampColumnWidth } from "./utils";

interface TableSeamResizeDeps {
  /** The table's final widths (the rendered stand — the doc's widths or the
   * auto-sized ones; the drag's start and the commit's stand). */
  widths: number[];
  doc: Doc;
  /** The table's id (the width's commit). */
  id: BlockId;
  /** The seam's resize session (shared with the add chip's + the handle's
   * guards — a press starts at most one session at a time). */
  resizeSessionRef: RefObject<ColumnResizeSession | null>;
}

function useTableSeamResize({ widths, doc, id, resizeSessionRef }: TableSeamResizeDeps) {
  const [resizePreview, setResizePreview] = useState<{ col: number; width: number } | null>(null);

  /**
   * The width's commit: the final widths over the whole column set in one
   * transact (one undo step, one wire update). The unchanged columns stand
   * their standing widths (the equal-value no-op writes nothing); the
   * widthless table's first gesture stands the full layout's materialization
   * (the auto's stand takes its explicit's stand). A structural change over
   * the column count (a concurrent restructure) stands the no-commit.
   */
  const commitWidths = (index: number, width: number): void => {
    const live = doc.getBlock(id);
    if (live === null || live.type !== "table" || live.columnOrder.length !== widths.length) return;
    try {
      doc.transact(() => {
        for (let i = 0; i < widths.length; i += 1) {
          doc.setTableColumnWidth(id, i, i === index ? width : widths[i]!);
        }
      });
    } catch {
      // A rejected width (a concurrent structural change won the race):
      // the doc stands as-is, the preview stands the doc's width.
    }
  };

  const onSeamPointerDown = (col: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || resizeSessionRef.current !== null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const startWidth = widths[col - 1] ?? MIN_COLUMN_WIDTH;
    resizeSessionRef.current = { col, startX: event.clientX, startWidth, width: startWidth };
  };

  const onSeamPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = resizeSessionRef.current;
    if (session === null) return;
    session.width = clampColumnWidth(session.startWidth + (event.clientX - session.startX));
    setResizePreview({ col: session.col, width: session.width });
  };

  /**
   * The seam release: the clamped width commits when it changed (one
   * transact, one undo step); a 0 px drag stands a no-op (no wire traffic).
   */
  const onSeamPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = resizeSessionRef.current;
    resizeSessionRef.current = null;
    setResizePreview(null);
    if (session === null || session.width === session.startWidth) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    commitWidths(session.col - 1, session.width);
  };

  /**
   * The seam's keyboard resize (the ARIA separator's pattern): the arrows
   * step the column's width by the key step — one commit per press (one
   * undo step), the clamp stands the no-op at the edges. The start stands
   * the stored width (the explicit's stand) or the rendered width over a
   * widthless table (the auto's stand — the minimum's stand would stand a
   * jump).
   */
  const onSeamKeyDown = (col: number) => (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const table = doc.getBlock(id);
    if (table === null || table.type !== "table") return;
    const current = table.attrs?.columnWidths?.[col - 1] ?? widths[col - 1] ?? MIN_COLUMN_WIDTH;
    const next = clampColumnWidth(current + (event.key === "ArrowRight" ? RESIZE_KEY_STEP_PX : -RESIZE_KEY_STEP_PX));
    if (next === current) return;
    commitWidths(col - 1, next);
  };

  const onSeamPointerCancel = () => {
    resizeSessionRef.current = null;
    setResizePreview(null);
  };

  /**
   * The add chip's press: starts the drag session (the capture keeps the
   * moves / the release on the chip). No preventDefault — the press's
   * click must stand (the no-drag release's single insert is the click
   * path; the pointerdown's preventDefault would suppress it).
   */

  return {
    resizePreview,
    onSeamPointerDown,
    onSeamPointerMove,
    onSeamPointerUp,
    onSeamPointerCancel,
    onSeamKeyDown,
  };
}

export { useTableSeamResize };
