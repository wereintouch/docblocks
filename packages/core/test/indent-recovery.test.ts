import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DocJSON } from "../src/schema";

const seed: DocJSON = {
  v: 1,
  id: "root",
  title: "Indent",
  createdAt: "2026-01-01T00:00:00Z",
  blocks: {
    root: { type: "root", children: ["a", "b", "c"] },
    a: { type: "paragraph", content: [{ text: "alpha", marks: {} }] },
    b: { type: "paragraph", attrs: { indent: 1 }, content: [{ text: "bravo", marks: {} }] },
    c: { type: "paragraph", attrs: { indent: 1 }, content: [{ text: "charlie", marks: {} }] },
  },
};

function exchange(a: Doc, b: Doc): void {
  const aUpdate = a.encodeUpdate(Y.encodeStateVector(b.raw));
  const bUpdate = b.encodeUpdate(Y.encodeStateVector(a.raw));
  a.applyUpdate(bUpdate);
  b.applyUpdate(aUpdate);
}

describe("concurrent indent recovery", () => {
  it.each(["a-first", "b-first"])("imports and reloads a shared-seed race, %s", (order) => {
    const base = fromJSON(seed).encode();
    const a = loadDoc(base);
    const b = loadDoc(base);
    a.updateBlock("b", { indent: 0 });
    b.updateBlock("c", { indent: 2 });
    const updates = [
      a.encodeUpdate(Y.encodeStateVector(loadDoc(base).raw)),
      b.encodeUpdate(Y.encodeStateVector(loadDoc(base).raw)),
    ];
    const merged = loadDoc(base);
    for (const update of order === "a-first" ? updates : [...updates].reverse()) merged.applyUpdate(update);
    const json = merged.toJSON();
    expect(validateDoc(json).some((error) => error.path === "blocks.c.attrs.indent")).toBe(true);
    const imported = fromJSON(json);
    const restored = loadDoc(merged.encode());
    for (const doc of [imported, restored]) {
      expect([doc.getText("a"), doc.getText("b"), doc.getText("c")]).toEqual(["alpha", "bravo", "charlie"]);
      expect(doc.getBlock("c")).toMatchObject({ attrs: { indent: 1 } });
    }
    exchange(restored, merged);
    expect(restored.toJSON()).toEqual(merged.toJSON());
    restored.insertText("a", 5, "!");
    merged.insertText("c", 7, "?");
    exchange(restored, merged);
    expect(restored.toJSON()).toEqual(merged.toJSON());
    expect(restored.getText("a")).toBe("alpha!");
    expect(restored.getText("c")).toBe("charlie?");
  });

  it("leaves a valid binary snapshot unchanged", () => {
    const bytes = fromJSON(seed).encode();
    expect(loadDoc(bytes).encode()).toEqual(bytes);
  });

  it("clamps the first block in a cell without changing its text", () => {
    const json: DocJSON = {
      ...seed,
      blocks: {
        root: { type: "root", children: ["table"] },
        table: { type: "table", columnOrder: ["col"], children: ["row"] },
        row: { type: "table-row", children: ["cell"] },
        cell: { type: "table-cell", attrs: { columnId: "col" }, children: ["text"] },
        text: { type: "paragraph", attrs: { indent: 2 }, content: [{ text: "cell", marks: {} }] },
      },
    };
    const doc = fromJSON(json);
    expect(doc.getText("text")).toBe("cell");
    expect(doc.getBlock("text")).toMatchObject({ attrs: { indent: 0 } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("rejects an invalid binary indent value", () => {
    const doc = fromJSON(seed);
    const block = doc.raw.getMap("blocks").get("c");
    expect(block).toBeInstanceOf(Y.Map);
    const attrs = (block as Y.Map<unknown>).get("attrs") as Y.Map<unknown>;
    attrs.set("indent", -1);
    expect(() => loadDoc(doc.encode())).toThrow();
  });

  it("does not hide invalid values or structure while recovering indent", () => {
    const invalid = structuredClone(seed);
    invalid.blocks.c = { type: "paragraph", attrs: { indent: -1 } };
    expect(() => fromJSON(invalid)).toThrow();
    invalid.blocks.c = { type: "paragraph", attrs: { indent: 2 } };
    invalid.blocks.root = { type: "root", children: ["a", "b", "c", "c"] };
    expect(() => fromJSON(invalid)).toThrow();
  });
});
