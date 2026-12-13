import { describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "../src/core";
import type { Block } from "../src/schema";

function zIndex(block: Block): number | undefined {
  return "attrs" in block ? (block.attrs as { zIndex?: number } | undefined)?.zIndex : undefined;
}

describe("canvas order notifications", () => {
  it("notifies a concurrently appended sibling when a remote deletion changes its derived index", () => {
    const seed = createDoc();
    const surface = seed.insertBlock("surface");
    const unchanged = seed.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const x = seed.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const peer = loadDoc(seed.encode());
    const y = seed.insertBlock("shape", { variant: "ellipse" }, { parent: surface });
    const changes: string[][] = [];
    const indexes: (number | undefined)[] = [];
    seed.onChange((change) => changes.push(change.blockIds));
    seed.onBlock(y, (block) => indexes.push(zIndex(block)));
    peer.removeBlock(x);
    seed.applyUpdate(peer.encode());
    expect(indexes).toEqual([2]);
    expect(new Set(changes[0])).toEqual(new Set([surface, x, y]));
    expect(changes[0]).not.toContain(unchanged);
  });

  it("updates both surfaces when a canvas item moves between them", () => {
    const doc = createDoc();
    const left = doc.insertBlock("surface");
    const right = doc.insertBlock("surface");
    const moved = doc.insertBlock("shape", { variant: "rect" }, { parent: left });
    const sibling = doc.insertBlock("shape", { variant: "ellipse" }, { parent: left });
    const untouched = doc.insertBlock("shape", { variant: "rect" }, { parent: right });
    const changes: string[][] = [];
    const indexes: (number | undefined)[] = [];
    doc.onChange((change) => changes.push(change.blockIds));
    doc.onBlock(sibling, (block) => indexes.push(zIndex(block)));
    doc.moveBlock(moved, right, 1);
    expect(indexes).toEqual([1]);
    expect(new Set(changes[0])).toEqual(new Set([left, right, moved, sibling]));
    expect(changes[0]).not.toContain(untouched);
  });

  it("reports only siblings whose index changed on reorder and undo", () => {
    const doc = createDoc();
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "ellipse" }, { parent: surface });
    const c = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const changes: string[][] = [];
    const indexes: (number | undefined)[] = [];
    doc.onChange((change) => changes.push(change.blockIds));
    doc.onBlock(b, (block) => indexes.push(zIndex(block)));
    doc.setZOrder(a, "forward");
    doc.undo();
    expect(indexes).toEqual([1, 2]);
    expect(changes).toHaveLength(2);
    for (const ids of changes) {
      expect(new Set(ids)).toEqual(new Set([surface, a, b]));
      expect(ids).not.toContain(c);
    }
  });
});
