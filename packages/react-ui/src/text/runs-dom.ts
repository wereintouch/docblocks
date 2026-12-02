import { type TextRun, isSafeLinkHref } from "docblocks-core";
import type { MentionKind, MentionMark } from "docblocks-core";

import { createMentionKindIcon } from "./mention-icons";
import { INLINE_CODE_CLASS, LINK_CLASS } from "./runs";

/**
 * The imperative counterpart of renderRuns (text/runs.tsx): build the
 * marked inline DOM of the runs and replace a container's children with
 * it. The contenteditable content is browser-owned while edited, so the
 * text DOM is managed outside of React — this builder is the single place
 * that (re)writes it from the store runs.
 *
 * Contract: the flat character offsets of the editing layer assume the
 * DOM text length equals the flattened run text, except the rendered-only
 * zero-width caret seats (they carry no logical character — the offset /
 * diff / logical reads strip them): the trailing line-break anchor
 * (LINE_ANCHOR_SLOT), appended when the text ends with a line break
 * (Chromium's contenteditable cannot seat a caret on a final empty line),
 * and the block-boundary mention chip's seat (MENTION_SEAT_SLOT), appended
 * over the chip's boundary when the first / the last run is a mention
 * (the element's slot over the boundary stands no visible caret over the
 * WebKit family). The mention chip's display label (the consumer's live
 * resolution over the target's id) is not the logical text either: the
 * chip stands the run's text over `data-mention-text` (the stored-text
 * projection), and the offset / diff reads count the chip over it.
 */

/** The data-slot of the trailing line-break anchor. */
const LINE_ANCHOR_SLOT = "docblocks/line-anchor";

/** The data-slot of the mention chip (an atomic, display-only inline run). */
const MENTION_SLOT = "docblocks/mention";

/** The data-slot of the mention chip's zero-width caret seat (the
 * block-boundary's stand: a block that begins with / ends with the chip
 * stands no text over the chip's boundary, and the browser's hit test +
 * the caret's render stand over the element's slot with no visible caret
 * (the WebKit family seats it over the block's end). The seat is an
 * editable zero-width character (the browser seats a caret over it,
 * unlike the line anchor's non-editable stand) and stands no logical
 * character: the offset / diff / logical reads strip its zero-width
 * character. */
const MENTION_SEAT_SLOT = "docblocks/mention-seat";

/** The chip's stored-text projection attribute (the logical text's source —
 * the run's text; the chip's visible text is the display's stand). */
const MENTION_TEXT_ATTR = "data-mention-text";

/** The chip's user-set display title's attribute (the override's stamp —
 * the absence is the default's stand). */
const MENTION_TITLE_ATTR = "data-mention-title";

/** A mention chip's label resolver (the consumer's live label over the target's id). */
type MentionLabelResolver = (kind: MentionKind, id: string) => string | null;

/** The mention chip's display label: the user-set title (the override's
 * stand — it stands over the consumer's live resolution), the resolver's
 * live label otherwise, the legacy mark's label snapshot over the run's
 * text (the insertion-time's stand). */
function mentionDisplayLabel(mention: MentionMark, text: string, resolve?: MentionLabelResolver): string {
  return mention.title ?? resolve?.(mention.kind, mention.id) ?? mention.label ?? text;
}

/** The zero-width caret seat of the trailing empty line. `contenteditable="false"` keeps the browser from absorbing typed text into the anchor. */
function lineBreakAnchor(): HTMLElement {
  const anchor = document.createElement("span");
  anchor.setAttribute("data-slot", LINE_ANCHOR_SLOT);
  anchor.setAttribute("contenteditable", "false");
  anchor.textContent = "\u200B";
  return anchor;
}

/** The zero-width caret seat of a block-boundary mention chip (the
 * editable stand — the browser's hit test and the caret's render stand
 * over the seat's text, the element's slot stands no caret). */
function mentionSeat(): HTMLElement {
  const seat = document.createElement("span");
  seat.setAttribute("data-slot", MENTION_SEAT_SLOT);
  seat.textContent = "\u200B";
  return seat;
}

/** The flattened run text as rendered. */
function renderedTextOf(runs: TextRun[]): string {
  return runs.reduce((text, run) => text + run.text, "");
}

/** Wrap the node in a new element with the given attributes. */
function wrap(node: Node, tag: string, attrs?: Record<string, string>): Node {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) element.setAttribute(name, value);
  element.appendChild(node);
  return element;
}

/**
 * Replace the container's children with the DOM of the given runs (the
 * same structure renderRuns renders: the exclusive code run renders
 * alone; the rest nest link, bold, italic, strike, underline, then the
 * color/highlight span, innermost to outermost). A trailing line break
 * gets the anchor appended after the last run; a block-boundary mention
 * chip (the first / the last run) gets the zero-width caret seat over
 * its boundary.
 */
function renderRunsInto(runs: TextRun[], container: HTMLElement, resolveMentionLabel?: MentionLabelResolver): void {
  const nodes: Node[] = [];
  // The block-boundary's seat: a first / last run that is a mention stands
  // the chip's boundary over no text (the element's slot's caret's stand).
  const firstRun = runs[0];
  const lastRun = runs[runs.length - 1];
  const firstIsMention = firstRun !== undefined && firstRun.marks.mention !== undefined;
  const lastIsMention = lastRun !== undefined && lastRun.marks.mention !== undefined;
  if (firstIsMention) nodes.push(mentionSeat());
  for (const run of runs) {
    // The mention renders alone: the chip is the atomic display of the label
    // snapshot. `contenteditable="false"` keeps the caret out of the chip
    // (the label is a data snapshot, not editable text); other marks on the
    // run do not restyle the chip (the mention is display-only).
    const mention = run.marks.mention;
    if (mention !== undefined) {
      const chip = document.createElement("span");
      chip.setAttribute("data-slot", MENTION_SLOT);
      chip.setAttribute("data-mention-kind", mention.kind);
      chip.setAttribute("data-mention-id", mention.id);
      chip.setAttribute("contenteditable", "false");
      // The stored-text projection: the run's text over the island. The
      // logical reads (the input-diff's text, the offset's mapping) count
      // the chip over this — the display label below never feeds the data.
      chip.setAttribute(MENTION_TEXT_ATTR, run.text);
      if (mention.title !== undefined) chip.setAttribute(MENTION_TITLE_ATTR, mention.title);
      // The kind's inline icon + the label's text node (the chip stays
      // atomic; the icon carries no text of its own). The label stands the
      // user-set title (the override's stand) over the consumer's live
      // resolution (the rename's live stand), the run's text otherwise (the
      // legacy mark's label snapshot stands the same stand).
      chip.appendChild(createMentionKindIcon(mention.kind));
      chip.appendChild(document.createTextNode(mentionDisplayLabel(mention, run.text, resolveMentionLabel)));
      nodes.push(chip);
      continue;
    }
    if (run.marks.code === true) {
      const code = document.createElement("code");
      code.className = INLINE_CODE_CLASS;
      code.textContent = run.text;
      nodes.push(code);
      continue;
    }
    let node: Node = document.createTextNode(run.text);
    // The link's href is gated over the public contract (the remote input
    // is not validated — the unsafe scheme stands the plain text). The
    // `rel`'s stand (the editor's click's open stands `noopener,noreferrer`
    // over the window.open's call, the native open's parity over it).
    if (run.marks.link !== undefined && isSafeLinkHref(run.marks.link.href))
      node = wrap(node, "a", {
        href: run.marks.link.href,
        rel: "noopener noreferrer",
        class: LINK_CLASS,
        "data-slot": "docblocks/link",
      });
    if (run.marks.bold === true) node = wrap(node, "strong");
    if (run.marks.italic === true) node = wrap(node, "em");
    if (run.marks.strike === true) node = wrap(node, "s");
    if (run.marks.underline === true) node = wrap(node, "u");
    const { color, highlight } = run.marks;
    if (color !== undefined || (highlight !== undefined && highlight.value !== undefined)) {
      const span = document.createElement("span");
      if (color !== undefined) span.style.color = color.value;
      if (highlight !== undefined && highlight.value !== undefined) {
        span.style.backgroundColor = highlight.value;
      }
      span.appendChild(node);
      node = span;
    }
    nodes.push(node);
  }
  if (lastIsMention) nodes.push(mentionSeat());
  container.replaceChildren(...nodes);
  if (renderedTextOf(runs).endsWith("\n")) container.appendChild(lineBreakAnchor());
}

export {
  renderRunsInto,
  LINE_ANCHOR_SLOT,
  MENTION_SLOT,
  MENTION_SEAT_SLOT,
  MENTION_TEXT_ATTR,
  MENTION_TITLE_ATTR,
  mentionDisplayLabel,
};
export type { MentionLabelResolver };
