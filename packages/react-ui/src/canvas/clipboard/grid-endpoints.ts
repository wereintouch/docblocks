import type { Block, BlockId, CanvasRef, ConnectorAttrs, Doc } from "docblocks-core";

import { endpointBoxOf, endpointPointOf, portOfNormal } from "../geometry";
import { snapGrid } from "../grid";
import { gridPort } from "../grid-ports";
import { findParentSurface } from "../insert";
import type { CanvasPoint } from "../viewport";
import { DEFAULT_ITEM } from "./constants";

/**
 * The endpoint remap pair (the two-pass toward — the render's parity: the
 * endpoint's legacy anchor stands toward the OTHER endpoint's stand (the
 * box's center, the free point, the origin over neither)).
 */
function remapEndpoints(
  doc: Doc,
  attrs: ConnectorAttrs,
  originalId: BlockId,
  copySet: Set<BlockId>,
  idMap: Map<BlockId, BlockId>,
  dx: number,
  dy: number
): ConnectorAttrs {
  // The endpoint resolution's context: the connector's own surface's
  // children (the refs resolve against the original's siblings — read
  // live: a concurrent removal dangles the ref and stands the lenient
  // skip) and the blocks map (the endpoint's box / the toward stand).
  const sourceSurface = findParentSurface(doc, originalId);
  const sourceChildren = sourceSurface !== null ? doc.getChildren(sourceSurface) : [];
  const blocks: Record<BlockId, Block> = {};
  for (const childId of sourceChildren) {
    const child = doc.getBlock(childId);
    if (child !== null) blocks[childId] = child;
  }
  const startRef = attrs.start;
  const endRef = attrs.end;
  const startBox = endpointBoxOf(startRef, sourceChildren, blocks);
  const endBox = endpointBoxOf(endRef, sourceChildren, blocks);
  const startFree = startRef.x !== undefined && startRef.y !== undefined ? { x: startRef.x, y: startRef.y } : null;
  const endFree = endRef.x !== undefined && endRef.y !== undefined ? { x: endRef.x, y: endRef.y } : null;
  const startToward = endBox !== null ? { x: endBox.x, y: endBox.y } : (endFree ?? { x: 0, y: 0 });
  const endToward = startBox !== null ? { x: startBox.x, y: startBox.y } : (startFree ?? { x: 0, y: 0 });
  const resolve = (ref: CanvasRef, toward: CanvasPoint) => endpointPointOf(ref, sourceChildren, blocks, toward);
  return {
    ...attrs,
    ...(attrs.points !== undefined && { points: attrs.points.map(([x, y]) => [snapGrid(x + dx), snapGrid(y + dy)]) }),
    ...(attrs.sectors !== undefined && {
      sectors: attrs.sectors.map((sector) => ({
        ...sector,
        offset: snapGrid(sector.offset + (sector.axis === "h" ? dy : dx)),
        from: [
          snapGrid((sector.axis === "v" ? sector.offset : sector.from[0]) + dx),
          snapGrid((sector.axis === "h" ? sector.offset : sector.from[1]) + dy),
        ],
        to: [
          snapGrid((sector.axis === "v" ? sector.offset : sector.to[0]) + dx),
          snapGrid((sector.axis === "h" ? sector.offset : sector.to[1]) + dy),
        ],
      })),
    }),
    start: remapEndpoint(doc, startRef, copySet, idMap, dx, dy, startToward, resolve),
    end: remapEndpoint(doc, endRef, copySet, idMap, dx, dy, endToward, resolve),
  };
}

/** The one endpoint's remap: the internal block ref stands the copy's id
 * (the port / the position stand — the ref's details preserve); the
 * external / the cross-doc ref stands the free point at the offset
 * position (the frozen side stands the resolution's normal — the
 * direction's contract; the unresolvable ref stands as-is — the broken
 * line stays broken); the free point shifts (the frozen direction
 * stands).
 */
function remapEndpoint(
  doc: Doc,
  ref: CanvasRef,
  copySet: Set<BlockId>,
  idMap: Map<BlockId, BlockId>,
  dx: number,
  dy: number,
  toward: CanvasPoint,
  resolve: (ref: CanvasRef, toward: CanvasPoint) => { x: number; y: number; nx: number; ny: number } | null
): CanvasRef {
  if (ref.blockId !== undefined && copySet.has(ref.blockId)) {
    const out: CanvasRef = { ...ref };
    out.blockId = idMap.get(ref.blockId) ?? ref.blockId;
    if (out.x !== undefined) out.x = snapGrid(out.x + dx);
    if (out.y !== undefined) out.y = snapGrid(out.y + dy);
    const block = doc.getBlock(out.blockId);
    return block === null ? out : gridPort(out, block.geometry ?? DEFAULT_ITEM);
  }
  if (ref.docId !== undefined || ref.blockId !== undefined) {
    const point = resolve(ref, toward);
    if (point === null) return { ...ref };
    const port = portOfNormal(point.nx, point.ny) ?? ref.port;
    const out: CanvasRef = { x: snapGrid(point.x + dx), y: snapGrid(point.y + dy) };
    if (port !== undefined) out.port = port;
    return out;
  }
  // The free point (x / y stand together per the validator).
  if (ref.x !== undefined && ref.y !== undefined) {
    const out: CanvasRef = { x: snapGrid(ref.x + dx), y: snapGrid(ref.y + dy) };
    if (ref.port !== undefined) out.port = ref.port;
    return out;
  }
  // The malformed ref (no ref, no point): the lenient stand as-is.
  return { ...ref };
}

export { remapEndpoints };
