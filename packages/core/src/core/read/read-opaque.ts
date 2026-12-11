/**
 * The cross-minor opaque read of an unknown-type block (a future minor's
 * data): the entry's fields as plain data, as-is. The reader/renderer stand
 * a placeholder (and the text without the unknown marks); the data is not
 * lost on save (the writer's opaque stand). The strict validator rejects it.
 */
import * as Y from "yjs";

import { setOwn } from "@docblocks-core/schema";
import type { OpaqueBlock, TextRun } from "@docblocks-core/schema";

import { OPAQUE_RUNS_ATTRIBUTE, opaqueContentSignature, opaqueTextRuns } from "../layout/opaque-content";
import { rawBlockMap } from "../layout/owned-children";
import type { TextDeltaOp } from "../text-model";
import { visibleBlockMap } from "./table-projection";
import { readPlainValue } from "./values";

function readOpaqueBlock(ydoc: Y.Doc, yblock: Y.Map<unknown>, type: unknown): OpaqueBlock {
  const block: OpaqueBlock = { type: typeof type === "string" ? type : "unknown" };

  const attrs = yblock.get("attrs");
  if (attrs instanceof Y.Map && attrs.size > 0) {
    // Sorted keys: the Y.Map iteration order is process-dependent, so
    // without normalization the toJSON() bytes would depend on the peer.
    const entries: Array<[string, unknown]> = [];
    attrs.forEach((value, key) => entries.push([key, readPlainValue(value)]));
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const plain: Record<string, unknown> = {};
    // The own-property stand: the reserved key (`__proto__`) becomes an own
    // data key, not the prototype's reassignment (the data survives the
    // export, the snapshot's prototype stands untouched).
    for (const [key, value] of entries) setOwn(plain, key, value);
    block.attrs = plain;
  }

  const geometry = yblock.get("geometry");
  if (geometry instanceof Y.Map && geometry.size > 0)
    block.geometry = readPlainValue(geometry) as Record<string, number>;

  const content = yblock.get("content");
  if (content instanceof Y.Text) {
    const runs = readOpaqueContent(content);
    if (runs !== undefined) block.content = runs;
  }

  const children = yblock.get("children");
  if (children instanceof Y.Array) {
    const ids = children.toArray().filter((childId): childId is string => {
      if (typeof childId !== "string") return false;
      return rawBlockMap(ydoc, childId) === null || visibleBlockMap(ydoc, childId) !== null;
    });
    if (ids.length > 0) block.children = ids;
  }

  // Additive top-level fields of a future minor: preserved as-is so a save
  // never drops data the engine does not know (the cross-minor stand). The
  // layout-only `parent` (the owner field) never reaches the JSON. Sorted
  // keys: the Y.Map iteration order is process-dependent, so the JSON key
  // order stays deterministic on every peer.
  const extra: Array<[string, unknown]> = [];
  yblock.forEach((value, key) => {
    if (
      key === "type" ||
      key === "attrs" ||
      key === "content" ||
      key === "children" ||
      key === "geometry" ||
      key === "parent"
    )
      return;
    extra.push([key, value]);
  });
  extra.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [key, value] of extra) {
    if (value instanceof Y.Text) {
      // A text field reads like the content: Y.Text -> runs (a plain value
      // must never leak a live Yjs type).
      const runs = opaqueTextRuns(value.toDelta() as TextDeltaOp[]);
      if (runs.length > 0) setOwn(block, key, runs);
      continue;
    }
    // The open key comes from the CRDT (the reserved-key's stand — the
    // own data key, the prototype untouched).
    setOwn(block, key, readPlainValue(value));
  }

  return block;
}

function readOpaqueContent(text: Y.Text): TextRun[] | undefined {
  const canonical = text.toDelta() as TextDeltaOp[];
  const saved: unknown = text.getAttribute(OPAQUE_RUNS_ATTRIBUTE);
  // Unaware peers edit only Y.Text. A changed text or mark takes precedence over saved runs.
  if (saved instanceof Y.Map && canonical.every((op) => typeof op.insert === "string")) {
    const runs = saved.get("runs");
    if (runs instanceof Y.Array && saved.get("canonical") === opaqueContentSignature(canonical)) {
      return readPlainValue(runs) as TextRun[];
    }
  }
  const runs = opaqueTextRuns(canonical);
  return runs.length > 0 ? runs : undefined;
}

export { readOpaqueBlock };
