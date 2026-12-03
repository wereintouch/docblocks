/**
 * The mention chip's block-boundary gesture: the chip standing at the
 * block's boundary (a first / last mention run) is deleted atomically —
 * the native engine eats the boundary seat's zero-width character instead
 * of the island (the seat's rendered stand over the chip's edge), so the
 * chip's deletion stands the command's stand (one transact,
 * engine-neutral). The Backspace's trailing stand shares the
 * `boundaryMentionRange`'s read.
 */
import type { KeyboardEvent } from "react";

import type { BlockId, Doc } from "docblocks-core";

import { MENTION_SLOT } from "../text";
import { focusCaretIn } from "./block-commands";
import { caretOffsetIn, editorRootOf } from "./dom-offset";
import { textLengthOf } from "./dom-offset-nodes";

type BoundaryDeleteArgs = {
  doc: Doc;
  id: BlockId;
  inner: HTMLElement;
};

/**
 * The logical range of the mention chip standing at the block's boundary
 * (the trailing / the leading stand) — null when the boundary stands no
 * chip (or the chip's range does not reach the boundary). The range's
 * length stands the chip's stored projection (the `textLengthOf`'s
 * stand over the island).
 */
function boundaryMentionRange(
  inner: HTMLElement,
  text: string,
  trailing: boolean
): { from: number; to: number } | null {
  const chips = Array.from(inner.querySelectorAll(`[data-slot="${MENTION_SLOT}"]`));
  const chip = (trailing ? chips[chips.length - 1] : chips[0]) ?? null;
  if (chip === null) return null;
  const from = caretOffsetIn(inner, chip, 0);
  if (trailing) return from + textLengthOf(chip) === text.length ? { from, to: text.length } : null;
  return from === 0 ? { from, to: from + textLengthOf(chip) } : null;
}

/** The Delete's stand over the mention chip's boundary seat (the leading
 * chip's atomic deletion; the trailing seat's no-op — the native engine
 * would eat the seat's zero-width character instead of standing).
 * A collapsed caret at the boundary only; a range / an inner position
 * passes to the browser / the input diff. */
function handleDeleteKey(event: KeyboardEvent<HTMLElement>, { doc, id, inner }: BoundaryDeleteArgs): boolean {
  if (event.key !== "Delete" || event.nativeEvent.isComposing) return false;
  const domSelection = window.getSelection();
  if (domSelection === null || domSelection.rangeCount === 0 || !domSelection.isCollapsed) return false;
  if (domSelection.anchorNode === null || !inner.contains(domSelection.anchorNode)) return false;
  const offset = caretOffsetIn(inner, domSelection.anchorNode, domSelection.anchorOffset);
  const text = doc.getText(id);
  if (offset === 0 && boundaryMentionRange(inner, text, false) !== null) {
    event.preventDefault();
    const range = boundaryMentionRange(inner, text, false)!;
    doc.deleteText(id, range.from, range.to);
    focusCaretIn(id, range.from, editorRootOf(inner));
    return true;
  }
  if (offset === text.length && boundaryMentionRange(inner, text, true) !== null) {
    // The trailing seat stands no deletion (the text's end) — the
    // default's suppression keeps the seat's character's stand.
    event.preventDefault();
    return true;
  }
  return false;
}

export { handleDeleteKey, boundaryMentionRange };
