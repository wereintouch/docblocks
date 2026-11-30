/**
 * The connector's variant switch (the toolbar's line-type picks): the
 * straight line's waypoints stand — the orthogonal / the curved route carries
 * none, so the stored bends drop in the same transaction as the type's write
 * (one undo step, one wire update). A re-pick of the current type writes
 * nothing; a concurrent removal stands the no-op.
 */
import type { BlockId, Doc } from "docblocks-core";

/** The line's three types. */
type ConnectorVariant = "straight" | "orthogonal" | "curved";

function setConnectorVariant(doc: Doc, id: BlockId, next: ConnectorVariant): void {
  const block = doc.getBlock(id);
  if (block === null || block.type !== "connector" || block.attrs === undefined) return;
  if ((block.attrs.variant ?? "straight") === next) return;
  const drops = next !== "straight" && block.attrs.points !== undefined;
  doc.transact(() => {
    doc.updateBlock(id, { variant: next });
    if (drops) doc.removeBlockAttr(id, "points");
  });
}

export { setConnectorVariant };
