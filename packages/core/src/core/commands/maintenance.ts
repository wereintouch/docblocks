import type * as Y from "yjs";

import type { BlockId, ConnectorAttrs, Geometry } from "@docblocks-core/schema";

import { InvalidAttrsError, InvalidOperationError } from "../errors";
import { MAINTENANCE_ORIGIN, assertOpenedStateArrived, localTransact } from "../layout";
import { readBlock } from "../read";
import { prepareBlockAttrs } from "./block-attrs";
import { prepareGeometry } from "./geometry";

type RoutePatch = Partial<Pick<ConnectorAttrs, "start" | "end" | "points" | "sectors">>;
interface MaintenancePatch {
  id: BlockId;
  geometry?: Partial<Geometry>;
  attrs?: RoutePatch;
}

/** Each target is independent: route repairs never change membership or the document tree. */
function applyMaintenancePatches(ydoc: Y.Doc, patches: readonly MaintenancePatch[]): void {
  if (!patches.length) return;
  assertOpenedStateArrived(ydoc);
  if (ydoc._transaction !== null) throw new InvalidOperationError("Maintenance must run outside a user transaction.");
  const writes: (() => void)[] = [];
  const seen = new Set<BlockId>();
  for (const { id, geometry, attrs } of patches) {
    if (seen.has(id)) throw new InvalidOperationError(`Duplicate maintenance target "${id}".`);
    seen.add(id);
    if (geometry !== undefined) {
      if (!geometry || typeof geometry !== "object") throw new InvalidOperationError("Expected a geometry patch.");
      const write = prepareGeometry(ydoc, id, geometry);
      if (write) writes.push(write);
    }
    if (attrs === undefined) continue;
    const block = readBlock(ydoc, id);
    if (block?.type !== "connector") throw new InvalidAttrsError("Only connector route attributes can be repaired.");
    const changed: RoutePatch = { ...attrs };
    for (const key of Reflect.ownKeys(attrs)) {
      if (key !== "start" && key !== "end" && key !== "points" && key !== "sectors")
        throw new InvalidAttrsError(`Invalid maintenance field "${String(key)}".`);
      if (JSON.stringify(attrs[key]) === JSON.stringify(block.attrs[key])) delete changed[key];
    }
    const write = prepareBlockAttrs(ydoc, id, changed);
    if (write) writes.push(write);
  }
  if (writes.length) {
    localTransact(
      ydoc,
      () => {
        for (const write of writes) write();
      },
      MAINTENANCE_ORIGIN
    );
  }
}

export { applyMaintenancePatches };
export type { MaintenancePatch };
