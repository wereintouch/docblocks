// The text layer's cross-unit surface: the runs renderer (the React-side
// render of the block's content runs — the inline code + link classes) +
// the imperative DOM renderer (the runs-dom: render the runs into a
// contenteditable element, the line-anchor slot, the mention slot).
export { INLINE_CODE_CLASS, LINK_CLASS, renderRuns } from "./runs";
export {
  LINE_ANCHOR_SLOT,
  MENTION_SEAT_SLOT,
  MENTION_SLOT,
  MENTION_TEXT_ATTR,
  MENTION_TITLE_ATTR,
  mentionDisplayLabel,
  renderRunsInto,
} from "./runs-dom";
export type { MentionLabelResolver } from "./runs-dom";
