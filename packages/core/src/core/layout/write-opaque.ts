/**
 * The layout's opaque block write (the cross-minor stand): the fields of an
 * unknown-type block (a future minor's data, the lenient load) are written
 * as-is, with no registry gating, so a save keeps the data the engine does
 * not know. The read path (`readOpaqueBlock`) keeps it intact too. The
 * type-specific fields (rows / rowOrder / columnOrder) belong to the known
 * types and are never written here.
 */
import * as Y from "yjs";

import type { OpaqueBlock, TextRun } from "@docblocks-core/schema";

import { markSetToAttrs } from "../text-model";
import type { TextDeltaOp } from "../text-model";
import type { AnyMap } from "./models";
import { OPAQUE_RUNS_ATTRIBUTE, opaqueContentSignature, opaqueTextRuns } from "./opaque-content";
import { isPlainObject, writeAttrValue, writeGeometry } from "./write-value";

/** Recursively stores opaque JSON without normalizing runs or losing nested own keys in binary. */
function opaqueContentValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const array = new Y.Array<unknown>();
    array.push(value.map(opaqueContentValue));
    return array;
  }
  if (isPlainObject(value)) {
    const map = new Y.Map<unknown>();
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) map.set(key, opaqueContentValue(entry));
    }
    return map;
  }
  return value;
}

function writeOpaqueText(yblock: AnyMap, runs: TextRun[]): void {
  const text = new Y.Text();
  const delta = runs
    .filter((run) => isPlainObject(run) && typeof run.text === "string" && run.text !== "")
    .map((run) => ({ insert: run.text, attributes: markSetToAttrs(run.marks ?? {}) }));
  if (delta.length > 0) text.applyDelta(delta);
  yblock.set("content", text);

  const canonical = text.toDelta() as TextDeltaOp[];
  const normalized = opaqueTextRuns(canonical);
  if (normalized.length > 0 && opaqueContentSignature(runs) === opaqueContentSignature(normalized)) return;

  // Keep the original runs only when canonical export would lose data or explicit presence.
  const saved = new Y.Map<unknown>();
  saved.set("canonical", opaqueContentSignature(canonical));
  saved.set("runs", opaqueContentValue(runs));
  text.setAttribute(OPAQUE_RUNS_ATTRIBUTE, saved);
}

function writeOpaqueBlock(blocks: AnyMap, id: string, block: OpaqueBlock): void {
  const yblock = new Y.Map<unknown>();
  yblock.set("type", block.type);

  if (isPlainObject(block.attrs)) {
    const attrEntries = Object.entries(block.attrs).filter(([, value]) => value !== undefined);
    if (attrEntries.length > 0) {
      const attrs = new Y.Map<unknown>();
      for (const [key, value] of attrEntries) writeAttrValue(attrs, key, value);
      yblock.set("attrs", attrs);
    }
  }

  // Canvas geometry: known coordinates numbers-only, additive fields as-is (writeGeometry).
  if (isPlainObject(block.geometry)) writeGeometry(yblock, block.geometry);

  if (Array.isArray(block.children)) {
    const children = new Y.Array<string>();
    for (const childId of block.children) if (typeof childId === "string") children.push([childId]);
    yblock.set("children", children);
  }

  // Additive top-level fields of a future minor: written as-is (the generic
  // storage semantics — primitives as-is, plain objects as nested Y.Maps,
  // arrays as Y.Arrays) so a save keeps the data the engine does not know.
  const known = new Set(["type", "attrs", "content", "children", "geometry"]);
  for (const [key, value] of Object.entries(block)) {
    if (known.has(key)) continue;
    writeAttrValue(yblock, key, value);
  }

  blocks.set(id, yblock);
  if (Array.isArray(block.content)) writeOpaqueText(yblock, block.content);
}

export { writeOpaqueBlock };
