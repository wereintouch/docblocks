import type { BlockId, Doc, ShapeAttrs } from "docblocks-core";
import { InvalidOperationError } from "docblocks-core";

import { detachGroupEndpoints } from "./detach-group-endpoints";
import { effectiveGeometry } from "./geometry";
import { enclosingGridBox, snapBox } from "./grid";
import { autoMembership } from "./membership";
import type { Box, CanvasPoint, PenStroke } from "./viewport";
import { unionBox } from "./viewport/geometry";

/** The shape's variant (the dock's shape tools; the pen reuses the rect variant — its points win in the render). */
type ShapeVariant = "rect" | "rounded" | "ellipse" | "diamond" | "cylinder" | "cloud";

/** The neutral default fill of a placed shape (the shape tools): a new
 *  figure has a modest body (the Miro/Figma look) and the fill's palette
 *  pick is the override (the explicit "none" entry keeps the stroke-only
 *  annotation frame). The pen's stroke is created without a fill (its
 *  `points` path renders the stroke only). The dark theme's corridor
 *  applies the hex's dark neutral value at render. */
const DEFAULT_SHAPE_FILL = "#e9ecef";

/**
 * The placement commands (the dock's tools): one `doc.transact` per placed
 * block — the insert plus the `setGeometry` (one undo step, one wire
 * update). The target is the FIRST surface in the root's child order
 * (created in the same transaction when the document has none); the
 * center anchor lands at the placement point.
 */

/** The first surface (root order); created in `doc.transact` when absent. */
function firstSurface(doc: Doc): BlockId {
  for (const id of doc.getChildren(doc.meta.id)) {
    if (doc.getBlock(id)?.type === "surface") return id;
  }
  let created: BlockId | null = null;
  doc.transact(() => {
    created = doc.insertBlock("surface");
  });
  return created!;
}

/**
 * A placed shape (rect / rounded / ellipse / diamond / cylinder / cloud)
 * at the point. Returns the new block id.
 */
function placeShape(doc: Doc, variant: ShapeVariant, point: CanvasPoint, size: { w: number; h: number }): BlockId {
  const surface = firstSurface(doc);
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("shape", { variant, fill: DEFAULT_SHAPE_FILL } satisfies ShapeAttrs, { parent: surface });
    doc.setGeometry(id, snapBox({ x: point.x, y: point.y, w: size.w, h: size.h }));
    // The centre inside a container joins it (the same transaction — one
    // undo step).
    autoMembership(doc, id);
  });
  return id!;
}

/**
 * A placed canvas-text at the point. Returns the new block id.
 */
function placeCanvasText(doc: Doc, point: CanvasPoint, size: { w: number; h: number }): BlockId {
  const surface = firstSurface(doc);
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("canvas-text", undefined, { parent: surface });
    doc.setGeometry(id, snapBox({ x: point.x, y: point.y, w: size.w, h: size.h }));
    autoMembership(doc, id);
  });
  return id!;
}

/**
 * A placed frame at the point (the viewport window — the childless box:
 * the content stands on the frame's own surface, not on the frame).
 * Returns the new frame id.
 */
function placeFrame(doc: Doc, point: CanvasPoint, size: { w: number; h: number }): BlockId {
  const surface = firstSurface(doc);
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("frame", undefined, { parent: surface });
    doc.setGeometry(id, snapBox({ x: point.x, y: point.y, w: size.w, h: size.h }));
  });
  return id!;
}

/**
 * A placed container (the reworked group):
 * an empty group (no members yet — the figures are dragged into it) with
 * its own free box. Returns the new group id.
 */
function placeContainer(doc: Doc, point: CanvasPoint, size: { w: number; h: number }): BlockId {
  const surface = firstSurface(doc);
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("group", { members: [] }, { parent: surface });
    doc.setGeometry(id, snapBox({ x: point.x, y: point.y, w: size.w, h: size.h }));
  });
  return id!;
}

/**
 * A placed connector between two canvas items of the same surface (the
 * endpoint refs; no own geometry — the overlay resolves the edge anchors).
 * Returns the new block id. Throws (and the transaction rolls back) when
 * the endpoints are not siblings of one surface.
 */
function placeConnector(doc: Doc, startId: BlockId, endId: BlockId): BlockId {
  const surface = findParentSurface(doc, startId);
  if (surface === null || findParentSurface(doc, endId) !== surface) {
    throw new InvalidOperationError("The connector's endpoints must be canvas items of the same surface.");
  }
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("connector", { start: { blockId: startId }, end: { blockId: endId } }, { parent: surface });
  });
  return id!;
}

/**
 * A placed pen stroke: the shape's points (the block-local stroke) + the
 * bbox geometry. Returns the new block id.
 */
function placePenStroke(doc: Doc, stroke: PenStroke): BlockId {
  const surface = firstSurface(doc);
  let id: BlockId | null = null;
  doc.transact(() => {
    id = doc.insertBlock("shape", { variant: "rect", points: stroke.points } satisfies ShapeAttrs, { parent: surface });
    doc.setGeometry(id, snapBox(stroke.geometry, true));
    autoMembership(doc, id);
  });
  return id!;
}

/** The parent surface's id of a canvas item (null when not a surface child). */
function findParentSurface(doc: Doc, id: BlockId): BlockId | null {
  for (const surfaceId of doc.getChildren(doc.meta.id)) {
    const surface = doc.getBlock(surfaceId);
    if (surface?.type !== "surface") continue;
    if (doc.getChildren(surfaceId).includes(id)) return surfaceId;
  }
  return null;
}

/**
 * The group creation: the selected canvas items stand the new group's
 * members in ONE transact (one undo step, one wire update), and the
 * members leave every earlier owner — a figure stands in one container
 * at a time (the automatic membership's parity for the explicit
 * grouping; without the leave the figure would stay a member of its old
 * group too, and the two markers would both move it). Returns the new
 * group id, or null for the ineligible selection (one member, a
 * connector / a group in the set, a page block, or the members across
 * surfaces — the group is a flat marker over its siblings, never a
 * container). No throw: the hotkey's no-op posture.
 */
function makeGroup(doc: Doc, ids: readonly BlockId[]): BlockId | null {
  if (ids.length < 2) return null;
  let surface: BlockId | null = null;
  const boxes: Box[] = [];
  for (const id of ids) {
    const block = doc.getBlock(id);
    if (block === null || block.type === "connector" || block.type === "group") return null;
    const owner = findParentSurface(doc, id);
    if (owner === null) return null; // a page block (no surface)
    if (surface === null) surface = owner;
    else if (owner !== surface) return null;
    boxes.push(effectiveGeometry(block));
  }
  const geometry = enclosingGridBox(unionBox(boxes)!);
  const members = new Set(ids);
  let created: BlockId | null = null;
  doc.transact(() => {
    for (const siblingId of doc.getChildren(surface!)) {
      const sibling = doc.getBlock(siblingId);
      if (sibling === null || sibling.type !== "group") continue;
      const kept = sibling.attrs.members.filter((memberId) => !members.has(memberId));
      if (kept.length !== sibling.attrs.members.length) doc.updateBlock(siblingId, { members: kept });
    }
    created = doc.insertBlock("group", { members: [...ids] }, { parent: surface! });
    doc.setGeometry(created, geometry);
  });
  return created;
}

/**
 * Dissolve a group while leaving its members in place and detaching its
 * connector endpoints at their current edge positions. Returns false for
 * a non-group id.
 */
function dissolveGroup(doc: Doc, id: BlockId): boolean {
  const block = doc.getBlock(id);
  if (block === null || block.type !== "group") return false;
  const surface = findParentSurface(doc, id);
  doc.transact(() => {
    if (surface !== null) detachGroupEndpoints(doc, id, surface);
    doc.removeBlock(id);
  });
  return true;
}

export {
  firstSurface,
  DEFAULT_SHAPE_FILL,
  placeShape,
  placeCanvasText,
  placeFrame,
  placeContainer,
  placeConnector,
  placePenStroke,
  findParentSurface,
  makeGroup,
  dissolveGroup,
};
