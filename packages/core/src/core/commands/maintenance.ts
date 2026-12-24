import type * as Y from "yjs";

import { setOwn } from "@docblocks-core/schema";
import type { BlockId, ConnectorAttrs, DatabaseFilterPayload, Geometry } from "@docblocks-core/schema";

import { InvalidAttrsError, InvalidOperationError } from "../errors";
import { MAINTENANCE_ORIGIN, assertOpenedStateArrived, localTransact } from "../layout";
import { readBlock } from "../read";
import { prepareBlockAttrs } from "./block-attrs";
import { prepareGeometry } from "./geometry";
import { blockTypeOf } from "./structure";

type RoutePatch = Partial<Pick<ConnectorAttrs, "start" | "end" | "points" | "sectors">>;
type MaintenancePatch =
  | { id: BlockId; geometry?: Partial<Geometry>; attrs?: RoutePatch & { filter?: never } }
  | {
      id: BlockId;
      geometry?: never;
      attrs: { filter: DatabaseFilterPayload } & Partial<Record<keyof RoutePatch, never>>;
    };

// Bound the nesting of condition values as well as groups for recursive cloning and encoding.
const MAX_FILTER_JSON_DEPTH = 128;

type FilterStorage = "map" | "array-item" | "plain";

function ownFilterData(object: object, key: string, invalid: InvalidAttrsError): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) throw invalid;
  return descriptor.value;
}

/** Snapshot only own JSON data, without reading accessors or retaining caller-owned objects. */
function snapshotFilterJson(
  value: unknown,
  storage: FilterStorage,
  ancestors: Set<object>,
  invalid: InvalidAttrsError
): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "object" || ancestors.has(value) || ancestors.size >= MAX_FILTER_JSON_DEPTH) throw invalid;

  const array = Array.isArray(value);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw invalid;
  const keys = Reflect.ownKeys(value);
  ancestors.add(value);
  if (array) {
    const length: unknown = Object.getOwnPropertyDescriptor(value, "length")?.value;
    if (typeof length !== "number" || keys.length !== length + 1) throw invalid;
    const items: unknown[] = [];
    for (let index = 0; index < length; index++) {
      const item = ownFilterData(value, String(index), invalid);
      items.push(snapshotFilterJson(item, storage === "map" ? "array-item" : "plain", ancestors, invalid));
    }
    ancestors.delete(value);
    return items;
  }
  if (!keys.every((key): key is string => typeof key === "string")) throw invalid;
  const copy: Record<string, unknown> = {};
  for (const key of keys.sort()) {
    // Yjs dispatches array entries via constructor; plain wire objects cannot round-trip __proto__.
    if ((storage === "array-item" && key === "constructor") || (storage !== "map" && key === "__proto__")) {
      throw invalid;
    }
    const entry = ownFilterData(value, key, invalid);
    setOwn(copy, key, snapshotFilterJson(entry, storage === "map" ? "map" : "plain", ancestors, invalid));
  }
  ancestors.delete(value);
  return copy;
}

function snapshotMaintenanceFilter(id: BlockId, attrs: unknown): DatabaseFilterPayload {
  const invalid = new InvalidAttrsError(`Invalid filter for block "${id}": expected storable plain JSON data.`);
  let copy: unknown;
  try {
    copy = snapshotFilterJson(attrs, "map", new Set(), invalid);
  } catch {
    // Input reflection can also throw before a descriptor is available.
    throw invalid;
  }
  if (!copy || typeof copy !== "object" || Reflect.ownKeys(copy).length !== 1 || !Object.hasOwn(copy, "filter")) {
    throw new InvalidAttrsError("Linked database maintenance requires only the filter attribute.");
  }
  // The block attrs validator checks the filter structure separately.
  return (copy as { filter: DatabaseFilterPayload }).filter;
}

/** Repairs change only the supplied fields, not membership or the document tree. */
function applyMaintenancePatches(ydoc: Y.Doc, patches: readonly MaintenancePatch[]): void {
  if (!patches.length) return;
  assertOpenedStateArrived(ydoc);
  if (ydoc._transaction !== null) throw new InvalidOperationError("Maintenance must run outside a user transaction.");
  const writes: (() => void)[] = [];
  const seen = new Set<BlockId>();
  for (const { id, geometry, attrs } of patches) {
    if (seen.has(id)) throw new InvalidOperationError(`Duplicate maintenance target "${id}".`);
    seen.add(id);
    if (geometry === undefined && attrs === undefined) continue;
    const block = attrs !== undefined || blockTypeOf(ydoc, id) === "database" ? readBlock(ydoc, id) : null;
    const tableId = block?.type === "database" ? block.attrs?.tableId : undefined;
    if (block?.type === "database" && typeof tableId === "string" && tableId.length > 0) {
      if (geometry !== undefined)
        throw new InvalidOperationError("Linked database maintenance cannot repair geometry.");
      const filter = snapshotMaintenanceFilter(id, attrs);
      const write = prepareBlockAttrs(ydoc, id, { filter });
      // Both the prepared filter and the stored snapshot have sorted object keys.
      if (write && JSON.stringify(filter) !== JSON.stringify(block.attrs.filter)) writes.push(write);
      continue;
    }
    if (geometry !== undefined) {
      if (!geometry || typeof geometry !== "object") throw new InvalidOperationError("Expected a geometry patch.");
      const write = prepareGeometry(ydoc, id, geometry);
      if (write) writes.push(write);
    }
    if (attrs === undefined) continue;
    if (block?.type !== "connector") {
      throw new InvalidAttrsError("Only connector route attributes and linked database filters can be repaired.");
    }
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
