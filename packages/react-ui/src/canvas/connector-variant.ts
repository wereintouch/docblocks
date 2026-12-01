/**
 * The connector's variant switch (the toolbar's line-type picks): the
 * straight line's waypoints stand — the orthogonal / the curved route carries
 * none, so the stored bends drop in the same transaction as the type's write
 * (one undo step, one wire update). The FIXED sectors (the orthogonal's
 * own) stand dropped over the non-orthogonal's switch (their model's
 * context). A re-pick of the current type writes nothing — the orthogonal's
 * re-pick stands the AUTO route's restore (the reader's custom bends' +
 * the fixed sectors' drop, `resetConnectorRoute`); a concurrent removal
 * stands the no-op.
 */
import type { BlockId, Doc } from "docblocks-core";

/** The line's three types. */
type ConnectorVariant = "straight" | "orthogonal" | "curved";

function setConnectorVariant(doc: Doc, id: BlockId, next: ConnectorVariant): void {
  const block = doc.getBlock(id);
  if (block === null || block.type !== "connector" || block.attrs === undefined) return;
  if ((block.attrs.variant ?? "straight") === next) return;
  const drops = next !== "straight" && block.attrs.points !== undefined;
  const dropsSectors = next !== "orthogonal" && block.attrs.sectors !== undefined;
  doc.transact(() => {
    doc.updateBlock(id, { variant: next });
    if (drops) doc.removeBlockAttr(id, "points");
    if (dropsSectors) doc.removeBlockAttr(id, "sectors");
  });
}

/**
 * The orthogonal's AUTO route's restore (the toolbar's re-pick of the
 * current type): the reader's custom bends (the stored points) + the
 * FIXED sectors drop in one transaction, so the automatic route returns.
 * The absent data's / the non-orthogonal's re-pick stands the no-op; a
 * concurrent removal stands the no-op too.
 */
function resetConnectorRoute(doc: Doc, id: BlockId): void {
  const block = doc.getBlock(id);
  if (block === null || block.type !== "connector" || block.attrs === undefined) return;
  if ((block.attrs.variant ?? "straight") !== "orthogonal") return;
  if (block.attrs.points === undefined && block.attrs.sectors === undefined) return;
  doc.transact(() => {
    if (block.attrs.points !== undefined) doc.removeBlockAttr(id, "points");
    if (block.attrs.sectors !== undefined) doc.removeBlockAttr(id, "sectors");
  });
}

export { resetConnectorRoute, setConnectorVariant };
