import type { CanvasRef, ConnectorAttrs, Doc } from "docblocks-core";

interface RouteMove {
  ids: readonly string[];
  connectorIds?: readonly string[];
  dx: number;
  dy: number;
}

function translatedRoute(attrs: ConnectorAttrs, dx: number, dy: number): Partial<ConnectorAttrs> {
  return {
    ...(attrs.points !== undefined && { points: attrs.points.map(([x, y]): [number, number] => [x + dx, y + dy]) }),
    ...(attrs.sectors !== undefined && {
      sectors: attrs.sectors.map((sector) => ({
        ...sector,
        offset: sector.offset + (sector.axis === "h" ? dy : dx),
        from: [sector.from[0] + dx, sector.from[1] + dy] as [number, number],
        to: [sector.to[0] + dx, sector.to[1] + dy] as [number, number],
      })),
    }),
  };
}

function movedConnectorAttrs(
  attrs: ConnectorAttrs,
  id: string,
  move: RouteMove | null,
  childIds?: readonly string[]
): ConnectorAttrs {
  if (move === null || move.ids.length === 0) return attrs;
  const selected = move.connectorIds?.includes(id) ?? false;
  const anchored = (ref: CanvasRef) =>
    ref.docId === undefined &&
    ref.blockId !== undefined &&
    move.ids.includes(ref.blockId) &&
    (childIds === undefined || childIds.includes(ref.blockId));
  if (!selected && !(anchored(attrs.start) && anchored(attrs.end))) return attrs;
  const hasFree = (ref: CanvasRef) =>
    ref.docId === undefined && ref.blockId === undefined && ref.x !== undefined && ref.y !== undefined;
  if (
    attrs.points === undefined &&
    attrs.sectors === undefined &&
    !(selected && (hasFree(attrs.start) || hasFree(attrs.end)))
  )
    return attrs;
  const free = (ref: CanvasRef): CanvasRef =>
    selected && ref.docId === undefined && ref.blockId === undefined && ref.x !== undefined && ref.y !== undefined
      ? { ...ref, x: ref.x + move.dx, y: ref.y + move.dy }
      : ref;
  return { ...attrs, ...translatedRoute(attrs, move.dx, move.dy), start: free(attrs.start), end: free(attrs.end) };
}

function commitMovedRoutes(doc: Doc, move: RouteMove): void {
  for (const surfaceId of doc.getChildren(doc.meta.id)) {
    if (doc.getBlock(surfaceId)?.type !== "surface") continue;
    const children = doc.getChildren(surfaceId);
    for (const id of children) {
      const block = doc.getBlock(id);
      if (block?.type !== "connector") continue;
      const attrs = movedConnectorAttrs(block.attrs, id, move, children);
      if (attrs === block.attrs) continue;
      doc.updateBlock(id, {
        ...(attrs.start !== block.attrs.start && { start: attrs.start }),
        ...(attrs.end !== block.attrs.end && { end: attrs.end }),
        ...(attrs.points !== block.attrs.points && { points: attrs.points }),
        ...(attrs.sectors !== block.attrs.sectors && { sectors: attrs.sectors }),
      });
    }
  }
}

export { commitMovedRoutes, movedConnectorAttrs, translatedRoute };
export type { RouteMove };
