/** The inline text types: the mark set + the mark names, the mention mark +
 *  its target kind, and the text run / block content. */

/** The mention mark's target kind. */
type MentionKind = "user" | "doc";

/** A mention: a weak ref to a consumer user / document. The mark stands
 *  the target's identity (the kind + the stable id) — the display label
 *  is the consumer's resolution (the `MentionProvider`'s `resolveLabel`,
 *  the run's text over the insertion-time label) unless the user set a
 *  display title (the `title`, the writer-supported override that stands
 *  over the live resolution at render time). The legacy `label` snapshot
 *  (pre-id-only stands) stands tolerated and ignored. Non-cascading (a
 *  removed target leaves the run's text standing). */
interface MentionMark {
  kind: MentionKind;
  id: string;
  /** The user-set display title (the override's stand: it stands over the
   *  consumer's live resolution at render; the absence is the default's
   *  stand — the live label over the run's text). The run's text (the
   *  logical text's source) stands untouched over a title's set / reset. */
  title?: string;
  /** The legacy label snapshot (tolerated over the lenient read; the
   *  writer stands the id-only mark). */
  label?: string;
}

/** The set of marks applied to a run. */
interface MarkSet {
  bold?: true;
  italic?: true;
  strike?: true;
  underline?: true;
  /** Exclusive: never coexists with other marks on the same run. */
  code?: true;
  /** http/https URL (the protocol-relative `//host` stands the same
   *  absolute class), `mailto:` email, `tel:` phone, or relative path. */
  link?: { href: string };
  /** A weak ref to a user / document (the id-only stand; the user-set
   *  display title is the optional `title`, the legacy label snapshot is
   *  tolerated). */
  mention?: MentionMark;
  /** Text color, hex `#RRGGBB` (alpha optional). */
  color?: { value: string };
  /** Text highlight, hex `#RRGGBB` (alpha optional). */
  highlight?: { value?: string };
  /**
   * The cross-minor opaque stand: an unknown mark name (a future minor's
   * data) is preserved as-is — the reader/renderer stand the text without
   * it, the data is not lost on save. The strict validator rejects it.
   */
  [name: string]: unknown;
}

/**
 * All known mark names (the MARK_REGISTRY keys; the MarkSet index signature
 * is the opaque stand for unknown names, not part of this union).
 */
type MarkName = "bold" | "italic" | "strike" | "underline" | "code" | "link" | "mention" | "color" | "highlight";

/** An inline text run: a span of text with the marks applied to it. */
interface TextRun {
  text: string;
  marks: MarkSet;
}

/** Inline text content of a block: an array of runs. */
type BlockContent = TextRun[];

export type { BlockContent, MarkName, MarkSet, MentionKind, MentionMark, TextRun };
