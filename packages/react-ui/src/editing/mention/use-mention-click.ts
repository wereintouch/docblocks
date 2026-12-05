/** Mention activation and its optional edit-mode caret fallback share one click handler. */
import { useEffect } from "react";
import type { RefObject } from "react";

import { useEditorContext } from "../../editor-provider";
import { caretOffsetIn, restoreSelection } from "../dom-offset";
import { chipSlot } from "../dom-offset-nodes";
import { CHIP_SELECTOR, mentionMarkOf } from "./mention-target";

const EDITOR_ROOT_SELECTOR = '[data-slot="docblocks/editor"]';
const INNER_SELECTOR = '[data-slot="docblocks/block-content"]';
const MENTION_CLICK_DRAG_PX = 4;

interface ChipPress {
  chip: HTMLElement;
  x: number;
  y: number;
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

/** An editable host, not the editor root, receives text input. */
function editingFocusIn(root: HTMLElement): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && root.contains(active) && active !== root;
}

/** Whether the selection's anchor is in this editor's text content. */
function caretInsideEditable(selection: Selection, root: HTMLElement): boolean {
  const anchor = selection.anchorNode;
  const element = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
  const inner = element?.closest<HTMLElement>(INNER_SELECTOR) ?? null;
  return inner !== null && root.contains(inner);
}

/** Find the explicit focus host without crossing a non-editable boundary. */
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

function hitChip(chip: HTMLElement, event: MouseEvent): boolean {
  // Inline hit targets can extend past the painted chip, even over adjacent text.
  const { clientX: x, clientY: y, target } = event;
  // An inline icon can paint outside its parent span's font box.
  if (target instanceof SVGElement) return true;
  return Array.from(chip.getClientRects()).some(
    ({ left, right, top, bottom }) => x >= left && x < right && y >= top && y < bottom
  );
}

function seatCaret(root: HTMLElement, { chip, after }: ChipPress): void {
  const selection = window.getSelection();
  if (selection === null || !selection.isCollapsed) return;
  const inner = chip.closest<HTMLElement>(INNER_SELECTOR);
  if (inner === null) return;
  if (!editingFocusIn(root) || !caretInsideEditable(selection, root)) {
    const host = editableFocusHostOf(inner);
    if (host === null) return;
    host.focus({ preventScroll: true });
  }
  const slot = chipSlot(chip, after);
  restoreSelection(inner, caretOffsetIn(inner, slot.node, slot.offset), null);
}

function useMentionClick(rootRef: RefObject<HTMLElement | null>): void {
  const { mentionInteractions, viewMode } = useEditorContext();
  const onClick = mentionInteractions?.onClick;
  useEffect(() => {
    if (viewMode && onClick === undefined) return;
    let press: ChipPress | null = null;
    const down = (event: MouseEvent): void => {
      press = null;
      if (event.button !== 0) return;
      const chip = chipOf(rootRef.current, event.target);
      if (chip === null) return;
      const { clientX: x, clientY: y } = event;
      const rect = chip.getBoundingClientRect();
      press = { chip, x, y, after: x >= rect.left + rect.width / 2 };
    };
    const click = (event: MouseEvent): void => {
      const current = event.detail > 0 ? press : null;
      press = null;
      const root = rootRef.current;
      const chip = chipOf(root, event.target);
      if (root === null || chip === null || event.button !== 0 || event.defaultPrevented) return;
      if (current !== null) {
        const distance = Math.hypot(event.clientX - current.x, event.clientY - current.y);
        if (current.chip !== chip || distance > MENTION_CLICK_DRAG_PX) return;
      }
      if (onClick !== undefined && (event.detail === 0 || hitChip(chip, event))) {
        const mention = mentionMarkOf(chip);
        if (mention !== null) onClick(mention, event);
      }
      // The callback can cancel caret placement or synchronously remove the chip.
      if (!event.defaultPrevented && !viewMode && current !== null && root.contains(chip)) seatCaret(root, current);
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("click", click);
    };
  }, [onClick, rootRef, viewMode]);
}

export { useMentionClick };
