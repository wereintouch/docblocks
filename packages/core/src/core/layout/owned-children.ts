import * as Y from "yjs";

import { getBlocks, rootBlockIdOf, rootOrderOf } from "./layout";

function rawBlockMap(ydoc: Y.Doc, id: string): Y.Map<unknown> | null {
  const block = getBlocks(ydoc).get(id);
  return block instanceof Y.Map ? block : null;
}

function blockOwnerId(block: Y.Map<unknown>): string | null {
  const parent = block.get("parent");
  return typeof parent === "string" && parent !== "" ? parent : null;
}

function rawChildOrder(ydoc: Y.Doc, id: string, block: Y.Map<unknown>): unknown[] {
  if (block.get("type") === "root" && id === rootBlockIdOf(ydoc)) return rootOrderOf(ydoc).toArray();
  const order = block.get("children");
  return order instanceof Y.Array ? order.toArray() : [];
}

/** Live entries in their owner's raw order, including children hidden by the read projection. */
function ownedChildIds(
  ydoc: Y.Doc,
  parentId: string,
  parent: Y.Map<unknown>,
  resolveLegacyOwner?: (id: string) => string | null
): string[] {
  const ids = new Set<string>();
  for (const id of rawChildOrder(ydoc, parentId, parent)) {
    if (typeof id !== "string") continue;
    const child = rawBlockMap(ydoc, id);
    if (child === null) continue;
    const owner = blockOwnerId(child);
    if (owner === parentId || (owner === null && (!resolveLegacyOwner || resolveLegacyOwner(id) === parentId))) {
      ids.add(id);
    }
  }
  return [...ids];
}

/** Traverses ownership without following stale references to another parent's children. */
function collectOwnedSubtree(
  ydoc: Y.Doc,
  rootIds: readonly string[],
  resolveLegacyOwner?: (id: string) => string | null
): Set<string> {
  const ids = new Set(rootIds);
  for (const id of ids) {
    const block = rawBlockMap(ydoc, id);
    if (block === null) continue;
    for (const childId of ownedChildIds(ydoc, id, block, resolveLegacyOwner)) ids.add(childId);
  }
  return ids;
}

export { blockOwnerId, collectOwnedSubtree, ownedChildIds, rawBlockMap, rawChildOrder };
