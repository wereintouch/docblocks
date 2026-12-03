/**
 * The DOM selection's restore + state checks over the block root: the
 * restore places the selection at the flat offsets (the locatePosition's
 * seat — the zero-width caret seats' stand), and the state checks read the
 * engine's selection (the inside / the orphaned's stand, the effective
 * focus end over the webkit's clamped focus read-back). The flat-offset's
 * mapping stands in the sibling offset module (this module stands the
 * selection's half of the surface — the re-exports keep the readers' path
 * over the offset module).
 */
import { locatePosition } from "./dom-offset";

/**
 * Place the DOM selection at flat character offsets inside the block
 * root: a caret when `to` is null, otherwise the span [from, to).
 * Handles the degenerate positions (both endpoints at 0, both at the
 * text end).
 */
function restoreSelection(root: HTMLElement, from: number, to: number | null): void {
  const selection = window.getSelection();
  if (selection === null) return;
  const start = locatePosition(root, from);
  const end = to === null ? start : locatePosition(root, to);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * Whether the current DOM selection (if any) is inside the element.
 */
function selectionInside(root: HTMLElement): boolean {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  return root.contains(range.startContainer) && root.contains(range.endContainer);
}

/**
 * Whether the current DOM selection is orphaned: it has a range whose
 * start container is no longer connected to the document (a rebuild of
 * the element's text detached the selection's nodes). An orphaned
 * selection belongs to the element that was rebuilt — its restore is the
 * recovery.
 */
function selectionOrphaned(): boolean {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) return false;
  const node = selection.getRangeAt(0).startContainer;
  return node !== document && !document.contains(node);
}

/**
 * The selection's focus end as the editor reads it: the engine's
 * `focusNode` / `focusOffset` — except when the range crosses a
 * contenteditable boundary and the focus reads back inside the anchor's
 * own editable (the webkit's clamped focus read-back: the engine clamps
 * the far endpoint there, so the anchor/focus pair cannot express the
 * cross range). The range's endpoints stand the derivation then: the
 * engine's range is faithful across the boundary even when the
 * anchor/focus read-back is not. The direction is the range's (the
 * clamped engine's anchor reads as the range's start) — the focus end is
 * the range's far endpoint over the anchor's, whatever its order.
 */
function effectiveFocusEnd(domSelection: Selection): { node: Node; offset: number } | null {
  if (domSelection.rangeCount === 0) return null;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = domSelection;
  if (focusNode === null || anchorNode === null) return null;
  const range = domSelection.getRangeAt(0);
  const anchorEditable = editableOfNode(anchorNode);
  const startEditable = editableOfNode(range.startContainer);
  const endEditable = range.startContainer === range.endContainer ? startEditable : editableOfNode(range.endContainer);
  const crosses = startEditable !== null && endEditable !== null && startEditable !== endEditable;
  if (crosses && anchorEditable !== null && anchorEditable.contains(focusNode)) {
    // The clamped stand: the far endpoint is the range's, not the read-back's.
    const anchorIsRangeStart = range.startContainer === anchorNode && range.startOffset === anchorOffset;
    return anchorIsRangeStart
      ? { node: range.endContainer, offset: range.endOffset }
      : { node: range.startContainer, offset: range.startOffset };
  }
  return { node: focusNode, offset: focusOffset };
}

/** The contenteditable that owns a node (the node's element or its parent's), or null. */
function editableOfNode(node: Node | null): Element | null {
  const element = node === null ? null : node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest('[contenteditable="true"]') ?? null;
}

export { restoreSelection, selectionInside, selectionOrphaned, effectiveFocusEnd, editableOfNode };
