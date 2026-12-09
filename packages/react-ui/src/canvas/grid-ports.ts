import type { BlockId, CanvasRef, ConnectorAttrs, Doc, Geometry } from "docblocks-core";

import { snapPortT } from "./grid";
import { findParentSurface } from "./insert";

function gridPort(ref: CanvasRef, box: Geometry): CanvasRef {
  if (ref.portT === undefined || ref.port === undefined) return ref;
  const length = ref.port === "east" || ref.port === "west" ? box.h : box.w;
  const portT = snapPortT(ref.portT, length);
  return ref.portT === portT ? ref : { ...ref, portT };
}

/** A resize and its dependent anchors belong to the same user edit. */
function updateResizedPorts(doc: Doc, id: BlockId, box: Geometry): void {
  const surface = findParentSurface(doc, id);
  if (surface === null) return;
  for (const child of doc.getChildren(surface)) {
    const block = doc.getBlock(child);
    if (block?.type !== "connector") continue;
    const patch: Partial<Pick<ConnectorAttrs, "start" | "end">> = {};
    for (const side of ["start", "end"] as const) {
      const ref = block.attrs[side];
      if (ref?.docId !== undefined || ref?.blockId !== id) continue;
      const next = gridPort(ref, box);
      if (next !== ref) patch[side] = next;
    }
    if (patch.start || patch.end) doc.updateBlock(child, patch);
  }
}

export { gridPort, updateResizedPorts };
