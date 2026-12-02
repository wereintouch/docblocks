/**
 * The DOM node detection (the `./dom-offset`'s shared reads): the editor
 * root's ownership, the text-editable block, the line-break anchor, the
 * mention chip's atomic island, the chip's adjacent slot, and the
 * flat-text length.
 */
import { LINE_ANCHOR_SLOT, MENTION_SEAT_SLOT, MENTION_SLOT, MENTION_TEXT_ATTR } from "../text";

/** A DOM caret/endpoint position: the node and the offset within it. */
type DomPosition = { node: Node; offset: number };

/**
 * The editor root (the docblocks/editor slot element) that owns the node;
 * the document when the node is not inside an editor. A page can render
 * the same doc in several editors (sync panes) — element lookups by block
 * id must be scoped to the one that owns the selection.
 */
function editorRootOf(node: Node): ParentNode {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest<HTMLElement>('[data-slot="docblocks/editor"]') ?? document;
}

/**
 * The closest text-editable block (the inner contenteditable
 * [data-block-id] element) containing the node; null when the node is in a
 * non-text block or detached.
 */
function textBlockOfNode(node: Node): HTMLElement | null {
  let current: Node | null = node;
  while (current !== null) {
    if (
      current instanceof HTMLElement &&
      current.dataset.blockId !== undefined &&
      current.getAttribute("contenteditable") === "true"
    ) {
      return current;
    }
    current = current.parentNode;
  }
  return null;
}

/** Whether the node is the line-break anchor element or its text. */
function isLineAnchor(node: Node | null): boolean {
  if (node === null) return false;
  if (node instanceof Element && node.getAttribute("data-slot") === LINE_ANCHOR_SLOT) return true;
  return node.parentElement?.getAttribute("data-slot") === LINE_ANCHOR_SLOT;
}

/** Whether the node is the mention chip's caret-seat element or its text
 * (the block-boundary's zero-width stand — the editable counterpart of the
 * line anchor). */
function isMentionSeat(node: Node | null): boolean {
  if (node === null) return false;
  if (node instanceof Element && node.getAttribute("data-slot") === MENTION_SEAT_SLOT) return true;
  return node.parentElement?.getAttribute("data-slot") === MENTION_SEAT_SLOT;
}

/** The logical characters a seat's text contributes (the zero-width
 * character stripped — the seat stands no logical character over its
 * rendered stand, the user's text over it (the input's transient) does). */
function seatLogicalLength(value: string | null | undefined): number {
  const text = value ?? "";
  let count = 0;
  for (const char of text) if (char !== "\u200B") count += 1;
  return count;
}

/** The logical characters a seat's text contributes over its prefix up to
 * the given DOM offset (the zero-width character's stand — the offset's
 * read-back). */
function seatLogicalPrefix(value: string | null | undefined, offset: number): number {
  const text = value ?? "";
  let count = 0;
  for (let i = 0; i < offset && i < text.length; i += 1) if (text.charCodeAt(i) !== 0x200b) count += 1;
  return count;
}

/** The seat's DOM offset over a logical offset within its text — the
 * LARGEST DOM offset standing before exactly that many logical characters
 * (a zero-width character's position stands its successor's — the
 * visible start over the seat's text). */
function seatDomOffset(value: string | null | undefined, logicalOffset: number): number {
  const text = value ?? "";
  let dom = 0;
  for (let d = 0; d <= text.length; d += 1) {
    if (seatLogicalPrefix(text, d) === logicalOffset) dom = d;
  }
  return dom;
}

/** The mention chip element owning the node (the atomic island's stand). */
function mentionChipOf(node: Node | null): HTMLElement | null {
  if (node === null) return null;
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : (node.parentElement ?? null);
  return element?.closest<HTMLElement>(`[data-slot="${MENTION_SLOT}"]`) ?? null;
}

/**
 * The element slot adjacent to the mention chip in its own parent (the
 * caret seat before / after the atomic island — the browser cannot seat a
 * caret inside the contenteditable=false chip's text, and a seat at the
 * child slot keeps the offset domain (the caretOffsetIn's walk counts the
 * chip's stored text — the projection's stand — over the preceding
 * children)).
 */
function chipSlot(chip: HTMLElement, after: boolean): DomPosition {
  const parent = chip.parentElement ?? chip;
  const index = Array.prototype.indexOf.call(parent.childNodes, chip);
  return { node: parent, offset: (index < 0 ? parent.childNodes.length : index) + (after ? 1 : 0) };
}

/**
 * The mention chip's stored-text projection: the island's `data-mention-text`
 * attribute (the renderer stands it over the run's text at render time) —
 * the logical text's source over the chip. The chip's visible text is the
 * consumer's live label (the display stand), which the logical reads never
 * count. null over the absent attribute (the legacy / consumer-built
 * chip) — the DOM text's stand then.
 */
function mentionProjectionOf(node: Node | null): string | null {
  return mentionChipOf(node)?.getAttribute(MENTION_TEXT_ATTR) ?? null;
}

/** The flat-text length a node contributes (elements sum their descendants; the line anchor contributes 0;
 * the mention chip's text node stands its stored projection's length, the DOM text's length otherwise;
 * the mention seat's text stands its zero-width character stripped). */
function textLengthOf(node: Node | null): number {
  if (node === null) return 0;
  if (isLineAnchor(node)) return 0;
  if (node.nodeType === Node.TEXT_NODE) {
    if (isMentionSeat(node)) return seatLogicalLength(node.nodeValue);
    const projection = mentionProjectionOf(node);
    return projection !== null ? projection.length : (node.nodeValue?.length ?? 0);
  }
  let sum = 0;
  for (const child of Array.from(node.childNodes)) sum += textLengthOf(child);
  return sum;
}

/** The line-break anchor element inside the root, or null. */
function lineAnchorOf(root: HTMLElement): HTMLElement | null {
  const anchor = root.querySelector<HTMLElement>(`:scope > [data-slot="${LINE_ANCHOR_SLOT}"]`);
  return anchor;
}

/**
 * The logical text of the inner editable: the DOM text with the line
 * anchor excluded (it carries no logical character); the mention seat's
 * zero-width character stripped (the user's text over it stands); the
 * mention chip's text node stands its stored projection (the island's
 * `data-mention-text` — the run's text; the display label is never logical
 * text). The anchor may sit mid-text once the browser has inserted content
 * after it, so it is excluded by structure, not by a trailing-character
 * strip. The input-diff and the store-convergence checks compare against
 * this, never the raw text.
 */
function logicalTextOf(root: HTMLElement): string {
  let text = "";
  const visit = (current: Node): void => {
    if (current.nodeType === Node.TEXT_NODE) {
      if (isMentionSeat(current)) {
        text += (current.nodeValue ?? "").replace(/\u200B/g, "");
        return;
      }
      const projection = mentionProjectionOf(current);
      text += projection ?? current.nodeValue ?? "";
      return;
    }
    if (current.nodeType !== Node.ELEMENT_NODE) return;
    if (isLineAnchor(current)) return;
    for (const child of Array.from(current.childNodes)) visit(child);
  };
  visit(root);
  return text;
}

export {
  chipSlot,
  editorRootOf,
  isLineAnchor,
  isMentionSeat,
  lineAnchorOf,
  logicalTextOf,
  mentionChipOf,
  mentionProjectionOf,
  seatDomOffset,
  seatLogicalLength,
  seatLogicalPrefix,
  textBlockOfNode,
  textLengthOf,
};
export type { DomPosition };
