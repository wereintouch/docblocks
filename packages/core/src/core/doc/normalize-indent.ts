import { BLOCK_REGISTRY, isRegisteredBlockType, ownsIndent } from "@docblocks-core/schema";
import type { DocJSON } from "@docblocks-core/schema";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function normalizeSequenceIndents(json: DocJSON): DocJSON {
  if (!isRecord(json) || !isRecord(json.blocks)) return json;
  let changed = false;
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
      if (!ownsIndent(block.type)) {
        prev = 0;
        continue;
      }
      const attrs = isRecord(block.attrs) ? block.attrs : undefined;
      const value = attrs?.indent;
      const indent = typeof value === "number" && Number.isInteger(value) ? value : 0;
      const canClamp = typeof value === "number" && Number.isInteger(value) && value >= 0;
      const final = canClamp ? Math.min(indent, prev + 1) : indent;
      if (final !== indent) {
        changed = true;
        next[id] = { ...block, attrs: { ...attrs, indent: final } };
      }
      prev = final;
    }
  }
  return changed ? ({ ...json, blocks: next } as DocJSON) : json;
}

export { normalizeSequenceIndents };
