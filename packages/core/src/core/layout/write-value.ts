/**
 * The layout's value writer: the primitive / nested-map / array storage of
 * one attr value (the block's attrs, the opaque block's fields, the geometry
 * subsets all go through it), the geometry writer the two block writers
 * share, and the plain-object guard.
 */
import * as Y from "yjs";

import type { AnyMap } from "./models";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Primitive attr values are stored directly; plain objects become nested Y.Maps, and arrays become Y.Arrays (array elements are stored as-is — the schema keeps them plain). */
function writeAttrValue(target: AnyMap, key: string, value: unknown): void {
  if (value === undefined) return;
  if (isPlainObject(value)) {
    const nested = new Y.Map<unknown>();
    for (const [nestedKey, nestedValue] of Object.entries(value)) writeAttrValue(nested, nestedKey, nestedValue);
    target.set(key, nested);
  } else if (Array.isArray(value)) {
    const array = new Y.Array<unknown>();
    // Clone the elements: a Yjs array holds plain values by reference, so
    // the caller's objects/arrays must not be aliased into the CRDT (a
    // post-call mutation would change the doc outside any transaction).
    for (const element of value) array.push([structuredClone(element)]);
    target.set(key, array);
  } else {
    target.set(key, value);
  }
}

/** The four known geometry coordinates (numbers-only contract); other keys are additive cross-minor data stored as-is. */
const GEOMETRY_COORDINATES = new Set(["x", "y", "w", "h"]);

/**
 * Write one block's geometry as a nested Y.Map under `geometry`: the known
 * coordinates keep the numbers-only contract (a corrupt non-finite value is
 * dropped); additive keys stand the generic as-is write (writeAttrValue), so
 * a save never loses a future minor's field. An empty result is never set.
 */
function writeGeometry(target: Y.Map<unknown>, geometry: Record<string, unknown>): void {
  const entries = new Y.Map<unknown>();
  let written = false;
  for (const [key, value] of Object.entries(geometry)) {
    if (value === undefined) continue;
    if (GEOMETRY_COORDINATES.has(key)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        entries.set(key, value);
        written = true;
      }
    } else {
      writeAttrValue(entries, key, value);
      written = true;
    }
  }
  if (written) target.set("geometry", entries);
}

export { isPlainObject, writeAttrValue, writeGeometry };
