/** The connector line's live preview's resolution (the in-flight move /
 * resize's stand — the lines follow the items mid-drag, the release
 * commit stands the same geometry in the doc: the line and the item stand
 * from one number): the previewed block map (the moved / resized figures'
 * geometry shifted by the session's delta) + the route's AVOIDANCE
 * obstacles (the surface's non-connector, non-container siblings' boxes —
 * the endpoint's own box stands too, a route over it is a crossing; the
 * CONTAINER (the group) stands no obstacle: its box is a FRAME, the line
 * routes through it to reach the members' boxes, not around them). */
import type { Block, BlockId } from "docblocks-core";

import type { Box } from "../canvas";
import { effectiveGeometry } from "./geometry";
import type { CanvasSession } from "./viewport";

/** The previewed blocks over the in-flight move / resize sessions (the
 * untouched blocks' references stand — the stable read's parity). */
function previewBlocksOf(
  session: Pick<CanvasSession, "movePreview" | "resizePreview">,
  blocks: Record<BlockId, Block>,
  childIds: readonly BlockId[]
): Record<BlockId, Block> {
  const { movePreview, resizePreview } = session;
  if (movePreview === null && resizePreview === null) return blocks;
  const next: Record<string, Block> = { ...blocks };
  for (const childId of childIds) {
    const item = next[childId];
    if (item === undefined || item.type === "connector") continue;
    if (resizePreview !== null && resizePreview.id === childId) {
      next[childId] = { ...item, geometry: { ...item.geometry, ...resizePreview.box } };
    } else if (movePreview !== null && movePreview.idSet.has(childId)) {
      const g = effectiveGeometry(item);
      next[childId] = {
        ...item,
        geometry: { x: g.x + movePreview.dx, y: g.y + movePreview.dy, w: g.w, h: g.h },
      };
    }
  }
  return next;
}

/** The route's AVOIDANCE obstacles' boxes (the previewed stand — the
 * dragged figure's box stands live, the line's re-route follows the
 * frame's). */
function connectorObstacleBoxes(previewBlocks: Record<BlockId, Block>, childIds: readonly BlockId[]): Box[] {
  const boxes: Box[] = [];
  for (const childId of childIds) {
    const item = previewBlocks[childId];
    if (item === undefined || item.type === "connector" || item.type === "group") continue;
    boxes.push(effectiveGeometry(item));
  }
  return boxes;
}

export { previewBlocksOf, connectorObstacleBoxes };
