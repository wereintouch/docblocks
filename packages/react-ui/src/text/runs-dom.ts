import { type TextRun, isSafeLinkHref } from "docblocks-core";
import type { MentionKind } from "docblocks-core";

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
 * DOM text length equals the flattened run text, except the trailing
 * line-break anchor (LINE_ANCHOR_SLOT): a rendered-only zero-width caret
 * seat appended when the text ends with a line break (Chromium's
 * contenteditable cannot seat a caret on a final empty line). The offset
 * and diff layers treat the anchor as carrying no logical character. The
 * mention chip's display label (the consumer's live resolution over the
 * target's id) is not the logical text either: the chip stands the run's
 * text over `data-mention-text` (the stored-text projection), and the
 * offset / diff reads count the chip over it.
 */

/** The data-slot of the trailing line-break anchor. */
const LINE_ANCHOR_SLOT = "docblocks/line-anchor";

/** The data-slot of the mention chip (an atomic, display-only inline run). */
const MENTION_SLOT = "docblocks/mention";

/** The chip's stored-text projection attribute (the logical text's source —
 * the run's text; the chip's visible text is the display's stand). */
const MENTION_TEXT_ATTR = "data-mention-text";

/** A mention chip's label resolver (the consumer's live label over the target's id). */
type MentionLabelResolver = (kind: MentionKind, id: string) => string | null;

/** The zero-width caret seat of the trailing empty line. `contenteditable="false"` keeps the browser from absorbing typed text into the anchor. */
function lineBreakAnchor(): HTMLElement {
  const anchor = document.createElement("span");
  anchor.setAttribute("data-slot", LINE_ANCHOR_SLOT);
  anchor.setAttribute("contenteditable", "false");
  anchor.textContent = "\u200B";
  return anchor;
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
 * gets the anchor appended after the last run.
 */
function renderRunsInto(runs: TextRun[], container: HTMLElement, resolveMentionLabel?: MentionLabelResolver): void {
  const nodes: Node[] = [];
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
      // The kind's inline icon + the label's text node (the chip stays
      // atomic; the icon carries no text of its own). The label stands the
      // consumer's live resolution over the target's id (the rename's live
      // stand), the insertion-time label otherwise (the run's text — the
      // legacy mark's label snapshot stands the same stand).
      chip.appendChild(createMentionKindIcon(mention.kind));
      chip.appendChild(
        document.createTextNode(resolveMentionLabel?.(mention.kind, mention.id) ?? mention.label ?? run.text)
      );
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
  container.replaceChildren(...nodes);
  if (renderedTextOf(runs).endsWith("\n")) container.appendChild(lineBreakAnchor());
}

export { renderRunsInto, LINE_ANCHOR_SLOT, MENTION_SLOT, MENTION_TEXT_ATTR };
export type { MentionLabelResolver };
