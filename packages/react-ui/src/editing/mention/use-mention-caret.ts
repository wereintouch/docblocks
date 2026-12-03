/**
 * The mention chip's caret stand: a click seats the caret on the side the
 * pointer pressed — the chip's left half before it, the right half after it
 * ("the end of the word").
 *
 * The seat stands over a live caret (the editor holds the focus + the
 * selection's anchor stands in a text inner) as the caret's move. Over a
 * press with no live caret (the editor's focus stands outside — the page's
 * chrome, another tab's focus) the click is the editing surface's focus's
 * entry over the plain text's click's parity: the block's editable host
 * takes the focus (the focus's preventScroll — the port's no-jump's stand,
 * the island's own focus's pull would drag the port to the root) and the
 * caret seats over the chip's slot in the same press — the island stands
 * no dead zone for the first click.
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

/** The inner's focus host: the inner's nearest editable ancestor (or the
 * inner itself) over its explicit contenteditable attribute — the page's
 * shared container (the inner's own div is not a focus target: the
 * editability is inherited, the attribute stands on the container), the
 * canvas-text's session's inner, or the cell's own mini-doc. The
 * contenteditable="false" boundary stops the walk (no host over a
 * non-editable's residue). */
function editableFocusHostOf(inner: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = inner;
  while (node !== null) {
    const editable = node.getAttribute("contenteditable");
    if (editable === "true") return node;
    if (editable === "false") return null;
    node = node.parentElement;
  }
  return null;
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
      const slot = chipSlot(current.chip, current.after);
      const offset = caretOffsetIn(inner, slot.node, slot.offset);
      const live = editingFocusIn(root) && caretInsideEditable(selection, root);
      if (live) {
        restoreSelection(inner, offset, null);
        return;
      }
      // The no-live-caret's stand: the first click's focus's entry (the
      // plain text's click's parity) over the block's editable host — the
      // preventScroll's focus keeps the port stable (the island's focus's
      // pull's stand), and the caret seats over the chip's slot in the same
      // press. A host-less inner (the canvas's non-editing session, the
      // read-only's residue) stands no seat — the canvas's own sessions
      // own the press.
      const host = editableFocusHostOf(inner);
      if (host === null) return;
      host.focus({ preventScroll: true });
      restoreSelection(inner, offset, null);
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
