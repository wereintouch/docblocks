import type { Block, BlockId, CanvasRef, Doc } from "docblocks-core";

import { connectorLineGeometryOf } from "./connector-line-geometry";
import { edgeAnchor, endpointBoxOf, endpointPointOf, portOfNormal } from "./geometry";
import { EMPTY_LINE_SESSION } from "./viewport";

function detachGroupEndpoints(doc: Doc, groupId: BlockId, surfaceId: BlockId): void {
  const siblings = doc.getChildren(surfaceId);
  const blocks: Record<BlockId, Block> = {};
  for (const id of siblings) {
    const block = doc.getBlock(id);
    if (block !== null) blocks[id] = block;
  }
  for (const id of siblings) {
    const block = blocks[id];
    if (block?.type !== "connector") continue;
    const { start, end } = block.attrs;
    if (start.blockId !== groupId && end.blockId !== groupId) continue;
    // Legacy orthogonal box routes can meet a different side than the direct ray.
    const route =
      block.attrs.variant === "orthogonal" && start.blockId && end.blockId && !start.port && !end.port
        ? connectorLineGeometryOf(id, block, siblings, blocks, EMPTY_LINE_SESSION)?.points
        : undefined;
    const detach = (ref: CanvasRef, other: CanvasRef, painted?: { x: number; y: number }): CanvasRef => {
      if (ref.docId !== undefined || ref.blockId !== groupId) return ref;
      const otherBox = endpointBoxOf(other, siblings, blocks);
      const toward =
        otherBox ?? (other.x !== undefined && other.y !== undefined ? { x: other.x, y: other.y } : { x: 0, y: 0 });
      const point = endpointPointOf(ref, siblings, blocks, toward);
      if (point === null) return ref;
      const box = painted && endpointBoxOf(ref, siblings, blocks);
      const normal = box && painted ? edgeAnchor(box, painted) : point;
      const port = portOfNormal(normal.nx, normal.ny);
      return { x: painted?.x ?? point.x, y: painted?.y ?? point.y, ...(port === null ? {} : { port }) };
    };
    const nextStart = detach(start, end, route?.[0]);
    const nextEnd = detach(end, start, route?.at(-1));
    if (nextStart !== start || nextEnd !== end) {
      doc.updateBlock(id, {
        ...(nextStart !== start && { start: nextStart }),
        ...(nextEnd !== end && { end: nextEnd }),
      });
    }
  }
}

export { detachGroupEndpoints };
