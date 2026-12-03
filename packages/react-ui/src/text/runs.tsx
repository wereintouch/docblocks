import { type CSSProperties, Fragment, type ReactNode } from "react";

import { type TextRun, isSafeLinkHref } from "docblocks-core";

import { SquareArrowOutUpRight, User } from "../shared/ui/icons";
import { mentionDisplayLabel } from "./runs-dom";
import type { MentionLabelResolver } from "./runs-dom";

/**
 * Render inline text runs with their marks (lenient reader contract:
 * unknown marks are ignored and the text is kept). The link's href is
 * gated over the public contract (the remote input is not validated —
 * an unsafe scheme stands the plain text, never the raw <a>). The mention
 * chip's label stands the given resolver's live label (the consumer's
 * `MentionProvider`'s `resolveLabel`) over the target's id, the
 * insertion-time label (the run's text) otherwise.
 */
function renderRuns(runs: TextRun[], resolveMentionLabel?: MentionLabelResolver): ReactNode {
  return runs.map((run, index) => <Fragment key={index}>{renderMarked(run, resolveMentionLabel)}</Fragment>);
}

/** The inline code run class (the token-driven inline styling). */
const INLINE_CODE_CLASS =
  "bg-(--docblocks-inline-code-background) rounded-(--docblocks-radius) p-(--docblocks-inline-code-padding)";

/** The link mark class (the link color token). */
const LINK_CLASS = "text-(--docblocks-link-color)";

/** The link's href over the public contract (the unsafe stand is none —
 *  the text renders plain). */
const linkHrefOf = (run: TextRun): string | undefined =>
  run.marks.link !== undefined && isSafeLinkHref(run.marks.link.href) ? run.marks.link.href : undefined;

/** One run: the exclusive code mark renders alone; the rest nest. */
function renderMarked(run: TextRun, resolveMentionLabel?: MentionLabelResolver): ReactNode {
  const { marks } = run;

  if (marks.mention !== undefined) {
    // The atomic display of the label: the kind's inline icon + the label
    // (the chip carries the target id for the consumer's live-label /
    // "removed" stands; the label stands the user-set title (the override's
    // stand) over the resolver's live stand, the insertion-time label
    // otherwise). The stored-text projection
    // (`data-mention-text` — the run's text) stands the logical text's
    // source over the chip; the display label never feeds the data.
    const mention = marks.mention;
    return (
      <span
        data-slot="docblocks/mention"
        data-mention-kind={mention.kind}
        data-mention-id={mention.id}
        data-mention-text={run.text}
        data-mention-title={mention.title}
        contentEditable={false}
      >
        {mention.kind === "user" ? (
          <User aria-hidden focusable="false" />
        ) : (
          <SquareArrowOutUpRight aria-hidden focusable="false" />
        )}
        {mentionDisplayLabel(mention, run.text, resolveMentionLabel)}
      </span>
    );
  }

  if (marks.code === true) return <code className={INLINE_CODE_CLASS}>{run.text}</code>;

  let node: ReactNode = run.text;
  const linkHref = linkHrefOf(run);
  if (linkHref !== undefined)
    node = (
      // The rel's stand (the security's parity over the consumer's
      // middle-click / the modified-click's native open — the editor's
      // own click's open stands `noopener,noreferrer` over the
      // window.open's call).
      <a href={linkHref} rel="noopener noreferrer" data-slot="docblocks/link" className={LINK_CLASS}>
        {node}
      </a>
    );
  if (marks.bold === true) node = <strong>{node}</strong>;
  if (marks.italic === true) node = <em>{node}</em>;
  if (marks.strike === true) node = <s>{node}</s>;
  if (marks.underline === true) node = <u>{node}</u>;

  const style: CSSProperties = {};
  if (marks.color !== undefined) style.color = marks.color.value;
  if (marks.highlight !== undefined && marks.highlight.value !== undefined) {
    style.backgroundColor = marks.highlight.value;
  }
  if (Object.keys(style).length > 0) node = <span style={style}>{node}</span>;

  return node;
}

export { renderRuns };
export { INLINE_CODE_CLASS, LINK_CLASS };
