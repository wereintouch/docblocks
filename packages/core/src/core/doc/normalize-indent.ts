import * as Y from "yjs";

import { BLOCK_REGISTRY, isRegisteredBlockType } from "@docblocks-core/schema";
import type { DocJSON } from "@docblocks-core/schema";

import { writeAttrStand } from "../commands/legacy-attrs";
import { loadOriginOf } from "../layout";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function normalizeSequenceIndents(json: DocJSON): { json: DocJSON; patches: Map<string, number> } {
  const patches = new Map<string, number>();
  if (!isRecord(json) || !isRecord(json.blocks)) return { json, patches };
  const blocks = json.blocks as Record<string, unknown>;
  const next = { ...blocks };
  for (const container of Object.values(blocks)) {
    if (!isRecord(container) || !isRegisteredBlockType(container.type)) continue;
    if (!BLOCK_REGISTRY[container.type].sequence || !Array.isArray(container.children)) continue;
    let prev = -1;
    for (const id of container.children) {
      if (typeof id !== "string" || !Object.hasOwn(blocks, id)) continue;
      const block = blocks[id];
      if (!isRecord(block)) continue;
      const attrs = isRecord(block.attrs) ? block.attrs : undefined;
      const value = attrs?.indent;
      const indent = typeof value === "number" && Number.isInteger(value) ? value : 0;
      const spec = isRegisteredBlockType(block.type) ? BLOCK_REGISTRY[block.type] : undefined;
      const canClamp =
        spec?.attrs !== undefined &&
        Object.hasOwn(spec.attrs, "indent") &&
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 0;
      const final = canClamp ? Math.min(indent, prev + 1) : indent;
      if (final !== indent) {
        patches.set(id, final);
        next[id] = { ...block, attrs: { ...attrs, indent: final } };
      }
      prev = final;
    }
  }
  return { json: patches.size === 0 ? json : ({ ...json, blocks: next } as DocJSON), patches };
}

function applySequenceIndents(ydoc: Y.Doc, patches: Map<string, number>): void {
  if (patches.size === 0) return;
  const blocks = ydoc.getMap("blocks");
  ydoc.transact(() => {
    for (const [id, indent] of patches) {
      const block = blocks.get(id);
      if (block instanceof Y.Map) writeAttrStand(ydoc, id, block, "indent", indent);
    }
  }, loadOriginOf(ydoc));
}

export { applySequenceIndents, normalizeSequenceIndents };
