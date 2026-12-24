import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";

const rawBlock = (doc: Y.Doc, id: string) => doc.getMap<Y.Map<unknown>>("blocks").get(id)!;

describe("binary snapshot repair retains the original history", () => {
  it("replays a stored insertion into the old child sequence before flattening", () => {
    const source = createDoc({ id: "root" });
    const parent = source.insertBlock("paragraph", {}, { id: "parent" });
    const children = new Y.Array<string>();
    rawBlock(source.raw, parent).set("children", children);
    function addChild(id: string) {
      source.insertBlock("paragraph", {}, { id });
      source.insertText(id, 0, id);
      const root = source.raw.getArray<string>("rootOrder");
      root.delete(root.toArray().indexOf(id), 1);
      rawBlock(source.raw, id).set("parent", parent);
      children.push([id]);
    }
    addChild("first");
    const base = source.encode();
    const vector = Y.encodeStateVector(source.raw);
    addChild("second");
    const diff = source.encodeUpdate(vector);
    const recovered = loadDoc(base, [diff, diff]);
    expect(recovered.getChildren("root")).toEqual([parent, "first", "second"]);
    expect(recovered.getText("second")).toBe("second");
    expect(recovered.getBlock("second")).toMatchObject({ attrs: { indent: 1 } });
    expect(validateDoc(recovered.toJSON())).toEqual([]);
    expect(recovered.canUndo).toBe(false);
  });

  it("does not repair opaque data that shares a name with a page attribute", () => {
    const base = createDoc({ id: "root" }).toJSON();
    const future = { type: "future", attrs: { indent: 4 } };
    const imported = fromJSON({ ...base, blocks: { root: { type: "root", children: ["future"] }, future } });
    const bytes = imported.encode();
    const restored = loadDoc(bytes);
    expect(imported.toJSON().blocks.future).toEqual(future);
    expect(restored.toJSON().blocks.future).toEqual(future);
    expect(restored.encode()).toEqual(bytes);
  });

  it("rejects an incomplete stored update log instead of returning a partial document", () => {
    const source = createDoc({ id: "root" });
    const text = source.insertBlock("paragraph");
    const base = source.encode();
    source.insertText(text, 0, "first");
    const vector = Y.encodeStateVector(source.raw);
    source.insertText(text, 5, "second");
    expect(() => loadDoc(base, [source.encodeUpdate(vector)])).toThrow("incomplete update history");
  });

  it.each(["span", "nesting"] as const)("replays original text deltas after %s repair", (repair) => {
    const source = createDoc({ id: "root" });
    const text = source.insertBlock("paragraph", {}, { id: "a-child" });
    source.insertText(text, 0, "base");
    const parent = source.insertBlock("paragraph", {}, { id: "z-parent" });
    const table = source.insertTable({ rows: [[[{ text: "cell", marks: {} }]]] });
    const cell = source.getChildren(source.getChildren(table)[0]!)[0]!;
    if (repair === "span") {
      (rawBlock(source.raw, cell).get("attrs") as Y.Map<unknown>).set("colspan", 7);
    } else {
      source.raw.transact(() => {
        source.raw.getArray("rootOrder").delete(0, 1);
        const children = new Y.Array<string>();
        rawBlock(source.raw, parent).set("children", children);
        children.push([text]);
        rawBlock(source.raw, text).set("parent", parent);
      });
    }
    const base = source.encode();
    const vector = Y.encodeStateVector(source.raw);
    source.insertText(text, 4, "!");
    const restored = loadDoc(base);
    restored.applyUpdate(source.encodeUpdate(vector));
    expect(restored.getText(text)).toBe("base!");
    if (repair === "span") {
      const anchor = restored.getBlock(cell);
      expect(anchor?.type).toBe("table-cell");
      expect(anchor?.type === "table-cell" && anchor.attrs).not.toHaveProperty("colspan");
    } else {
      expect(restored.getChildren("root")).toEqual([parent, text, table]);
      expect(restored.getBlock(text)).toMatchObject({ attrs: { indent: 1 } });
    }
    expect(restored.canUndo).toBe(false);
    restored.insertText(text, 0, "new ");
    source.applyUpdate(restored.encodeUpdate(Y.encodeStateVector(source.raw)));
    expect(source.getText(text)).toBe("new base!");
    expect(source.toJSON()).toEqual(restored.toJSON());
    expect(validateDoc(restored.toJSON())).toEqual([]);
    const reloaded = loadDoc(restored.encode());
    expect(reloaded.toJSON()).toEqual(restored.toJSON());
    expect(Y.encodeStateVector(reloaded.raw)).toEqual(Y.encodeStateVector(restored.raw));
  });
});
