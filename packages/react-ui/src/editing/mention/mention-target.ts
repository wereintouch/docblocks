import type { MentionMark } from "docblocks-core";

import { MENTION_SLOT, MENTION_TITLE_ATTR } from "../../text";

const CHIP_SELECTOR = `[data-slot="${MENTION_SLOT}"]`;

/** Read the stored identity and title override, not the live display label. */
function mentionMarkOf(chip: HTMLElement): MentionMark | null {
  const kind = chip.getAttribute("data-mention-kind");
  const id = chip.getAttribute("data-mention-id");
  if ((kind !== "user" && kind !== "doc") || id === null) return null;
  const title = chip.getAttribute(MENTION_TITLE_ATTR);
  return { kind, id, ...(title !== null ? { title } : {}) };
}

export { CHIP_SELECTOR, mentionMarkOf };
