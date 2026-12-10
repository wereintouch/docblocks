/**
 * The canvas geometry command: setGeometry. The geometry is a block field
 * (not an attr), so it has its own command instead of going through
 * updateBlock. A command validates first (typed errors, no silent no-ops)
 * and then mutates in one transaction with the local origin.
 */
import * as Y from "yjs";

import { setOwn } from "@docblocks-core/schema";
import type { Geometry } from "@docblocks-core/schema";

import { InvalidGeometryError, UnknownBlockError } from "../errors";
import { localTransact } from "../layout";
import { blockTypeOf, getBlockMap } from "./structure";

/** The block's stored geometry as plain numbers; null when absent or corrupt. */
function readGeometry(block: Y.Map<unknown>): Geometry | null {
  const geometry = block.get("geometry");
  if (!(geometry instanceof Y.Map)) return null;
  const plain: Record<string, number> = {};
  geometry.forEach((value, key) => {
    if (typeof value === "number") setOwn(plain, key, value);
  });
  const { x, y, w, h } = plain;
  if (x === undefined || y === undefined || w === undefined || h === undefined) return null;
  return { x, y, w, h };
}

/**
 * Sets the canvas geometry of a block: a partial patch MERGES with the
 * existing geometry and the result must be complete (x/y/w/h all present
 * — a partial on a block without a geometry is an error), `null` removes
 * the geometry (the block returns to the flow / the default canvas
 * position). Patch values are validated (finite x/y, w/h > 0); a patch
 * carrying an unknown key is rejected. An equal-value set is a no-op
 * (zero update bytes). Only the supplied keys that actually change are
 * written into the existing map — a partial patch must not re-write the
 * keys it does not carry, or it would race a concurrent peer's edit of
 * an unsupplied key with a stale local value.
 */
function setGeometry(ydoc: Y.Doc, blockId: string, geometry: Partial<Geometry> | null): void {
  const write = prepareGeometry(ydoc, blockId, geometry);
  if (write) localTransact(ydoc, write);
}

function prepareGeometry(ydoc: Y.Doc, blockId: string, geometry: Partial<Geometry> | null): (() => void) | undefined {
  const type = blockTypeOf(ydoc, blockId);
  if (type === null) throw new UnknownBlockError(`Unknown block "${blockId}".`);
  // The group carries its OWN geometry (the container's free box): the
  // container stands its own box — the members'
  // absolute coordinates stand (the group-move batch moves the box and the
  // members by one delta).
  const block = getBlockMap(ydoc, blockId);
  if (block === null) throw new UnknownBlockError(`Unknown block "${blockId}".`);

  if (geometry === null) {
    if (readGeometry(block) === null) return; // no-op: there is no geometry to remove
    return () => block.delete("geometry");
  }

  const patch: Partial<Geometry> = Object.create(null);
  for (const key of Reflect.ownKeys(geometry)) {
    if (key !== "x" && key !== "y" && key !== "w" && key !== "h") {
      throw new InvalidGeometryError(`Unknown field "${String(key)}" for geometry.`);
    }
    const value = geometry[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new InvalidGeometryError(`geometry.${key} must be a finite number (got ${value}).`);
    }
    if ((key === "w" || key === "h") && value <= 0) {
      throw new InvalidGeometryError(`geometry.${key} must be positive (got ${value}).`);
    }
    patch[key] = value;
  }

  const current = readGeometry(block);
  const mergedX = patch.x ?? current?.x;
  const mergedY = patch.y ?? current?.y;
  const mergedW = patch.w ?? current?.w;
  const mergedH = patch.h ?? current?.h;
  if (mergedX === undefined || mergedY === undefined || mergedW === undefined || mergedH === undefined) {
    throw new InvalidGeometryError(
      `Incomplete geometry: x, y, w and h are required — block "${blockId}" has no existing geometry to merge into.`
    );
  }

  if (
    current !== null &&
    current.x === mergedX &&
    current.y === mergedY &&
    current.w === mergedW &&
    current.h === mergedH
  ) {
    return; // no-op: an equal-value set emits no update
  }

  return () => {
    // The nested map is single-authored (created with the block): update the
    // existing one in place, create it when the block had no geometry.
    // Only the supplied keys that actually differ are written: re-writing
    // an unchanged key would stand a redundant CRDT write that races the
    // peer's concurrent edit of the same key (the merged result was
    // validated above; the missing keys either stand absent on a fresh map
    // or already hold the merged value on the existing one).
    const existing = block.get("geometry");
    const map: Y.Map<unknown> = existing instanceof Y.Map ? existing : new Y.Map<unknown>();
    if (!(existing instanceof Y.Map)) block.set("geometry", map);
    for (const key of ["x", "y", "w", "h"] as const) {
      const value = patch[key];
      if (value !== undefined && map.get(key) !== value) map.set(key, value);
    }
  };
}

export { prepareGeometry, setGeometry };
