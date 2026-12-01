/**
 * The mention chip's caret stand: a click seats the caret on the side the
 * pointer pressed — the chip's left half before it, the right half after it
 * ("the end of the word").
 *
 * The press over the chip belongs to the island (the mousedown's default is
 * suppressed — the browser's own seat would pull the focus and the scroll
 * port over the shared page editable) and plants no focus of its own: a
 * press over the chip from outside the editing surface stands the consumer's
 * delivery only (the island is never a focus's entry). The seat stands over
 * a live caret — a text inner of this editor holds the focus — where the
 * chip's click is the caret's move: the chip's slot in the flat text is the
 * boundary, the block's inner takes the caret.
 *
 * The press's side is recorded at the mousedown and applied at the mouseup
 * over a plain click only: a drag stands a range (the selection's own
 * contract) and is left untouched. The listeners stand over the document,
 * scoped at event time to this editor's root — a nested editor (a
 * sync-embed) stands its own instance's stand.
 */
import { useEffect } from "react";
import type { RefObject } from "react";

import { caretOffsetIn, restoreSelection } from "../dom-offset";
import { chipSlot } from "../dom-offset-nodes";

const CHIP_SELECTOR = '[data-slot="docblocks/mention"]';
const EDITOR_ROOT_SELECTOR = '[data-slot="docblocks/editor"]';
const INNER_SELECTOR = '[data-slot="docblocks/block-content"]';

/** The press's stand over a chip (the recorded side + the chip). */
interface ChipPress {
  chip: HTMLElement;
  /** True over the chip's right half (the caret after it). */
  after: boolean;
}

/** The chip of the event's target when it belongs to this editor root. */
function chipOf(root: HTMLElement | null, target: EventTarget | null): HTMLElement | null {
  if (root === null || !(target instanceof Element) || !root.contains(target)) return null;
  const chip = target.closest<HTMLElement>(CHIP_SELECTOR);
  if (chip === null) return null;
  // A nested editor's chip belongs to that editor's own root.
  return chip.closest<HTMLElement>(EDITOR_ROOT_SELECTOR) === root ? chip : null;
}

/** Whether this editor holds the focus (the page's shared editable or a
 * block's own inner; a nested editor stands its own root). */
function editingFocusIn(root: HTMLElement | null): boolean {
  if (root === null) return false;
  const active = document.activeElement;
  return active instanceof HTMLElement && root.contains(active) && active !== root;
}

/** Whether the selection's anchor stands in a text inner of this editor (the
 * live caret's stand over the press). */
function caretInsideEditable(selection: Selection, root: HTMLElement): boolean {
  const anchor = selection.anchorNode;
  const element = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
  const inner = element?.closest<HTMLElement>(INNER_SELECTOR) ?? null;
  return inner !== null && root.contains(inner);
}

function useMentionChipCaret(rootRef: RefObject<HTMLElement | null>, viewMode: boolean): void {
  useEffect(() => {
    if (viewMode) return;
    let press: ChipPress | null = null;
    const down = (event: MouseEvent): void => {
      press = null;
      if (event.button !== 0) return;
      const chip = chipOf(rootRef.current, event.target);
      if (chip === null) return;
      const rect = chip.getBoundingClientRect();
      press = { chip, after: event.clientX >= rect.left + rect.width / 2 };
    };
    const up = (event: MouseEvent): void => {
      const current = press;
      press = null;
      if (current === null || chipOf(rootRef.current, event.target) !== current.chip) return;
      const selection = window.getSelection();
      if (selection === null) return;
      // A drag stands a non-collapsed range: the selection's own gesture
      // stays untouched (the island's press suppresses the default, so a
      // plain press stands no range at all).
      if (selection.rangeCount > 0 && !selection.isCollapsed) return;
      const inner = current.chip.closest<HTMLElement>(INNER_SELECTOR);
      const root = rootRef.current;
      if (inner === null || root === null) return;
      // The seat stands over a live caret only: the press plants no focus
      // from outside the editing surface (the island's own stand). The
      // page's edit mode is one shared editable over the blocks' inners, so
      // the caret reads off the selection's anchor and the surface's own
      // focus — the focus's entry stays the consumer's press elsewhere.
      if (!editingFocusIn(root) || !caretInsideEditable(selection, root)) return;
      const slot = chipSlot(current.chip, current.after);
      restoreSelection(inner, caretOffsetIn(inner, slot.node, slot.offset), null);
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("mouseup", up, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("mouseup", up, true);
    };
  }, [rootRef, viewMode]);
}

export { useMentionChipCaret };
