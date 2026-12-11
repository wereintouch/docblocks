import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, loadDoc } from "../src/core";
import { undoManagerOf } from "../src/core/history";

function exchange(a: ReturnType<typeof createDoc>, b: ReturnType<typeof createDoc>): void {
  const left = a.encode();
  const right = b.encode();
  a.applyUpdate(right);
  b.applyUpdate(left);
}

function rawChildren(doc: ReturnType<typeof createDoc>, id: string): string[] {
  const block = doc.raw.getMap("blocks").get(id);
  if (!(block instanceof Y.Map)) throw new Error("Missing block");
  const children = block.get("children");
  if (!(children instanceof Y.Array)) throw new Error("Missing children");
  return children.toArray() as string[];
}

describe("projected ownership after concurrent moves", () => {
  it("preserves a moved indented paragraph when the losing cell head is deleted", () => {
    const seed = createDoc({ id: "cell-race" });
    seed.insertBlock("paragraph");
    const text = seed.insertBlock("paragraph", { indent: 1 });
    seed.insertText(text, 0, "surviving text");
    const cells = [0, 1].map(() => {
      const table = seed.insertBlock("table");
      const row = seed.insertBlock("table-row", undefined, { parent: table });
      return seed.insertBlock("table-cell", undefined, { parent: row });
    });
    const heads = cells.map((cell) => seed.insertBlock("paragraph", {}, { parent: cell }));
    const base = seed.encode();
    const a = loadDoc(base);
    const b = loadDoc(base);
    a.moveBlock(text, cells[0]!, 1);
    b.moveBlock(text, cells[1]!, 1);
    exchange(a, b);
    const ownerIndex = a.getChildren(cells[0]!).includes(text) ? 0 : 1;
    const loserIndex = 1 - ownerIndex;
    expect(a.getChildren(cells[ownerIndex]!)).toEqual([heads[ownerIndex], text]);
    expect(a.getChildren(cells[loserIndex]!)).toEqual([heads[loserIndex]]);
    expect(rawChildren(a, cells[loserIndex]!)).toContain(text);
    a.removeBlock(heads[loserIndex]!);
    exchange(a, b);
    for (const doc of [a, b, loadDoc(a.encode()), loadDoc(b.encode())]) {
      expect(doc.getText(text)).toBe("surviving text");
      expect(doc.getChildren(cells[ownerIndex]!)).toEqual([heads[ownerIndex], text]);
      expect(doc.getChildren(cells[loserIndex]!)).toEqual([]);
    }
    expect(a.toJSON()).toEqual(b.toJSON());
  });

  it("treats a sole owned canvas child as an edge after concurrent moves", () => {
    const seed = createDoc({ id: "surface-race" });
    const source = seed.insertBlock("surface");
    const surfaces = [seed.insertBlock("surface"), seed.insertBlock("surface")];
    const x = seed.insertBlock("shape", { variant: "rect" }, { parent: source });
    const ys = surfaces.map((surface) => seed.insertBlock("shape", { variant: "ellipse" }, { parent: surface }));
    const base = seed.encode();
    const a = loadDoc(base);
    const b = loadDoc(base);
    a.moveBlock(x, surfaces[0]!, 1);
    b.moveBlock(x, surfaces[1]!, 1);
    exchange(a, b);
    const ownerIndex = a.getChildren(surfaces[0]!).includes(x) ? 0 : 1;
    const loserIndex = 1 - ownerIndex;
    expect(a.getChildren(surfaces[ownerIndex]!)).toEqual([ys[ownerIndex], x]);
    expect(a.getChildren(surfaces[loserIndex]!)).toEqual([ys[loserIndex]]);
    expect(rawChildren(a, surfaces[loserIndex]!)).toContain(x);
    const before = a.encode();
    const undoDepth = undoManagerOf(a.raw).undoStack.length;
    const updates: Uint8Array[] = [];
    a.raw.on("update", (update: Uint8Array) => updates.push(update));
    a.setZOrder(ys[loserIndex]!, "forward");
    expect(a.encode()).toEqual(before);
    expect(updates).toHaveLength(0);
    expect(undoManagerOf(a.raw).undoStack).toHaveLength(undoDepth);
    expect(a.toJSON()).toEqual(b.toJSON());
  });
});
