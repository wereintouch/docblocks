import * as Y from "yjs";

import { BLOCK_REGISTRY, isRegisteredBlockType } from "@docblocks-core/schema";
import type { DocJSON } from "@docblocks-core/schema";

import { removeAttrStand, writeAttrStand } from "../commands/legacy-attrs";
import { loadOriginOf, rootOrderOf } from "../layout";
import { ownedChildIds, rawBlockMap } from "../layout/owned-children";
import { isPlainObject } from "../layout/write-value";

function attrsOf(block: DocJSON["blocks"][string]): Record<string, unknown> {
  return "attrs" in block && isPlainObject(block.attrs) ? block.attrs : {};
}

/** Current text projections omit children. Include visible legacy descendants only for load-time validation and flattening. */
function includeLegacyChildren(ydoc: Y.Doc, json: DocJSON): void {
  for (const [id, block] of Object.entries(json.blocks)) {
    if (!isRegisteredBlockType(block.type) || !BLOCK_REGISTRY[block.type].legacyChildrenTypes) continue;
    const raw = rawBlockMap(ydoc, id);
    if (!raw || !(raw.get("children") instanceof Y.Array)) continue;
    const children = ownedChildIds(ydoc, id, raw).filter((child) => Object.hasOwn(json.blocks, child));
    if (children.length) json.blocks[id] = { ...block, children };
  }
}

/** Insert promoted descendants after their original anchors without replacing existing sequence items. */
function promoteChildren(ydoc: Y.Doc, parent: string, order: Y.Array<string>, before: string[], after: string[]): void {
  const anchors = new Set(before);
  const promoted = new Set(after.filter((id) => !anchors.has(id)));
  // A stale move may already have left an unowned copy in the destination order.
  const original = order.toArray();
  for (let i = original.length - 1; i >= 0; i--) if (promoted.has(original[i]!)) order.delete(i, 1);
  const positions = new Map<string, number>();
  order.toArray().forEach((id, i) => {
    if (!positions.has(id)) positions.set(id, i);
  });
  for (let end = after.length; end > 0;) {
    let start = end - 1;
    while (start > 0 && promoted.has(after[start]!)) start--;
    if (start + 1 < end) {
      const ids = after.slice(start + 1, end);
      order.insert(positions.get(after[start]!)! + 1, ids);
      for (const id of ids) rawBlockMap(ydoc, id)!.set("parent", parent);
    }
    end = start;
  }
}

/** Repair only normalized fields: incremental updates still address the base's original maps, text and order. */
function repairSnapshot(ydoc: Y.Doc, before: DocJSON, after: DocJSON): void {
  ydoc.transact(() => {
    for (const [id, block] of Object.entries(after.blocks)) {
      const prev = before.blocks[id]!;
      if (block === prev) continue;
      const raw = rawBlockMap(ydoc, id)!;
      const attrs = attrsOf(block);
      const previous = attrsOf(prev);
      for (const key of ["indent", "colspan", "rowspan"] as const) {
        if (previous[key] === attrs[key]) continue;
        if (attrs[key] === undefined) removeAttrStand(ydoc, raw, key);
        else writeAttrStand(ydoc, id, raw, key, attrs[key]);
      }
      if (!("children" in prev) || !Array.isArray(prev.children)) continue;
      if (!("children" in block) || !Array.isArray(block.children)) raw.delete("children");
      else if (block.children.length > prev.children.length) {
        const order = id === before.id ? rootOrderOf(ydoc) : raw.get("children");
        if (order instanceof Y.Array) promoteChildren(ydoc, id, order, prev.children, block.children);
      }
    }
  }, loadOriginOf(ydoc));
}

export { includeLegacyChildren, repairSnapshot };
