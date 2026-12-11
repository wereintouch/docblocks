import { describe, expect, it } from "vitest";

import { createDoc, fromJSON } from "../src/core";
import { validateDoc } from "../src/schema";

describe("owned validation", () => {
  it("rejects prototype-named nested fields in strict mode while preserving them in lenient mode", () => {
    const doc = createDoc({ id: "doc" });
    const id = doc.insertBlock("sync-embed", { ref: { docId: "other", blockId: "block" } });
    const json = doc.toJSON();
    const block = json.blocks[id];
    if (block?.type !== "sync-embed" || !block.attrs?.ref) throw new Error("Expected a sync embed");
    Object.defineProperty(block.attrs.ref, "constructor", { value: "future", enumerable: true });
    expect(validateDoc(json).map((error) => error.path)).toContain(`blocks.${id}.attrs.ref.constructor`);
    expect(validateDoc(json, true)).toEqual([]);
    expect(fromJSON(json).toJSON().blocks[id]).toEqual(block);
  });
});
