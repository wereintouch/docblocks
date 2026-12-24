/**
 * The per-block text/children reads: the normalized runs of a text block,
 * the ordered child ids (the owner filter, the dangling-id drop), the
 * flattened run text.
 */
import * as Y from "yjs";

import { BLOCK_REGISTRY } from "@docblocks-core/schema";
import type { BlockId, TextRun } from "@docblocks-core/schema";

import { effectiveBlockType } from "../layout/column-order";
import { contentOf, hiddenParagraph } from "../layout/converted-paragraph";
import { ownedChildIds } from "../layout/owned-children";
import { normalizeRuns } from "../normalize";
import { attrsToMarkSet } from "../text-model";
import type { TextDeltaOp } from "../text-model";
import { visibleBlockMap } from "./table-projection";
import { isKnownBlockType } from "./values";

/** Normalized runs of a text block; [] for non-text types or missing blocks. */
function readRuns(ydoc: Y.Doc, blockId: string): TextRun[] {
  const yblock = visibleBlockMap(ydoc, blockId);
  if (!yblock) return [];
  const type = effectiveBlockType(yblock);
  if (!isKnownBlockType(type) || !BLOCK_REGISTRY[type].content) return [];
  const content = contentOf(ydoc, yblock);
  if (!(content instanceof Y.Text)) return [];
  // The runs stand the Y.Text's delta: each insert op is a span carrying its
  // marks as the character attributes.
  const raw: TextRun[] = [];
  for (const op of content.toDelta() as TextDeltaOp[]) {
    if (typeof op.insert !== "string") continue;
    raw.push({ text: op.insert, marks: attrsToMarkSet(op.attributes) });
  }
  return normalizeRuns(raw);
}

/** Ordered child ids; [] for non-containers or missing blocks. */
function readChildren(ydoc: Y.Doc, id: string): BlockId[] {
  const yblock = visibleBlockMap(ydoc, id);
  if (yblock === null) return [];
  const type = effectiveBlockType(yblock);
  if (!isKnownBlockType(type) || !BLOCK_REGISTRY[type].children) return [];
  if (type !== "table-row") {
    const ids = ownedChildIds(ydoc, id, yblock);
    return type === "root" || type === "table-cell" ? ids.filter((child) => !hiddenParagraph(ydoc, child)) : ids;
  }
  return ownedChildIds(ydoc, id, yblock).filter((childId) => visibleBlockMap(ydoc, childId) !== null);
}

/** Flattened run text; "" for non-text types or missing blocks. */
function readText(ydoc: Y.Doc, blockId: string): string {
  let text = "";
  for (const run of readRuns(ydoc, blockId)) text += run.text;
  return text;
}

export { readChildren, readRuns, readText };
