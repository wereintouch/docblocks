/** The gesture release's DEAD sectors' prune (the sector's model): the
 * orthogonal line's sectors (the extent ≤ 0 over the RELEASE's geometry —
 * the route stands stitched
 * over the solver's dead's list) stand pruned from the data (the stitched
 * route's data's parity — the sector's return stands the explicit new
 * drag). The prune stands OVER the caller's release transact (the one
 * undo step's parity over the geometry's write). The no-change's stand
 * (the no-dead's list) writes nothing. */
import type { Block, ConnectorBlock, Doc } from "docblocks-core";

import { connectorLineGeometryOf } from "../connector-line-geometry";
import type { CanvasSession } from "./viewport-store";

/** The no-op geometry session (the committed geometry's read — no
 * in-flight preview over the prune's pass). */
const PRUNE_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

/** The connector's type guard (the lenient read's narrowing). */
function isConnectorBlock(block: Block): block is ConnectorBlock {
  return block.type === "connector";
}

/** The dead's sectors' prune over every surface (the committed geometry's
 * read — the in-flight sessions' stand none: the prune stands the
 * release's committed state). */
function pruneDeadSectors(doc: Doc): void {
  for (const surfaceId of doc.getChildren(doc.meta.id)) {
    const surface = doc.getBlock(surfaceId);
    if (surface === null || surface.type !== "surface") continue;
    const children = doc.getChildren(surfaceId);
    const blocks: Record<string, Block> = {};
    for (const childId of children) {
      const child = doc.getBlock(childId);
      if (child !== null) blocks[childId] = child;
    }
    for (const childId of children) {
      const block = blocks[childId];
      if (block === undefined || !isConnectorBlock(block)) continue;
      const attrs = block.attrs;
      if (attrs === undefined || (attrs.variant ?? "straight") !== "orthogonal") continue;
      const sectors = attrs.sectors ?? [];
      if (sectors.length === 0) continue;
      const geometry = connectorLineGeometryOf(childId, block, children, blocks, PRUNE_SESSION);
      if (geometry === null || geometry.deadSectors.length === 0) continue;
      const dead = new Set(geometry.deadSectors);
      const kept = sectors.filter((_, index) => !dead.has(index));
      if (kept.length === sectors.length) continue;
      if (kept.length === 0) doc.removeBlockAttr(childId, "sectors");
      else doc.updateBlock(childId, { sectors: kept });
    }
  }
}

export { pruneDeadSectors };
