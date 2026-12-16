import { describe, expect, it } from "vitest";

import { fromJSON } from "../src/core";
import { validateDoc } from "../src/schema";
import { canvasDoc, newDoc, withBlock } from "./canvas.helpers";

const link = { from: 0, to: 2, href: "https://example.com", text: "😀" };

describe("canvas label attributes", () => {
  it("roundtrips and undoes independent label formatting", () => {
    const doc = newDoc();
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect", text: "😀 hello" }, { parent: surface });
    doc.updateBlock(shape, { bold: true, textLinks: [link] });
    expect(fromJSON(doc.toJSON()).getBlock(shape)).toEqual(doc.getBlock(shape));
    doc.undo();
    expect(doc.getBlock(shape)).toMatchObject({ type: "shape", attrs: { variant: "rect", text: "😀 hello" } });
    expect(doc.getBlock(shape)).not.toHaveProperty("attrs.textLinks");
  });

  it("keeps additive fields on existing links while validating new links strictly", () => {
    const doc = newDoc();
    const parent = doc.insertBlock("surface");
    const id = doc.insertBlock("shape", { variant: "rect", text: "😀", textLinks: [link] }, { parent });
    const json = doc.toJSON();
    const block = json.blocks[id];
    if (block?.type !== "shape") throw new Error("Missing shape");
    block.attrs = { ...block.attrs, textLinks: [{ ...link, future: "extra" }] };
    expect(validateDoc(json).length).toBeGreaterThan(0);
    const loaded = fromJSON(json);
    loaded.updateBlock(id, { bold: true });
    const keep = { ...link, future: "extra" };
    const other = { ...link, from: 2, to: 4 };
    loaded.updateBlock(id, { textLinks: [keep, other] });
    expect(loaded.getBlock(id)).toMatchObject({ attrs: { textLinks: [keep, other] } });
    const changed = { ...keep, future: "changed" };
    expect(() => loaded.updateBlock(id, { textLinks: [changed, other] })).toThrow();
  });

  it("accepts stale links and formatting on all supported types", () => {
    for (const [id, block] of [
      ["sh1", { type: "shape", attrs: { variant: "rect", text: "changed", bold: true, textLinks: [link] } }],
      ["f1", { type: "frame", attrs: { title: "", bold: false, fontSize: 512, textLinks: [link] } }],
      [
        "c1",
        { type: "connector", attrs: { start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, bold: true, textLinks: [link] } },
      ],
      ["t1", { type: "canvas-text", attrs: { bold: true } }],
    ] as const)
      expect(validateDoc(withBlock(id, block))).toEqual([]);
    const doc = newDoc();
    const surface = doc.insertBlock("surface");
    expect(() =>
      doc.insertBlock(
        "group",
        { members: [], title: "x", bold: true, fontSize: 8, textLinks: [link] },
        { parent: surface }
      )
    ).not.toThrow();
  });

  it("rejects malformed, unsafe, overlapping and unsorted links through commands and JSON", () => {
    const invalid = [
      [{ ...link, href: "javascript:alert(1)" }],
      [{ ...link, from: -1 }],
      [{ ...link, from: 0.5 }],
      [{ ...link, to: 0 }],
      [{ ...link, text: "" }],
      [{ ...link, text: "x" }],
      [link, { ...link, from: 1, to: 3 }],
      [{ ...link, from: 3, to: 5 }, link],
      [{ ...link, extra: true }],
    ];
    for (const textLinks of invalid) {
      const json = withBlock("sh1", { type: "shape", attrs: { variant: "rect", textLinks } });
      expect(validateDoc(json).length).toBeGreaterThan(0);
      const doc = newDoc();
      const surface = doc.insertBlock("surface");
      expect(() => doc.insertBlock("shape", { variant: "rect", textLinks }, { parent: surface })).toThrow();
    }
  });

  it("validates updates for every label and rejects links on canvas text", () => {
    const doc = newDoc();
    const surface = doc.insertBlock("surface");
    const ids = [
      doc.insertBlock("shape", { variant: "rect" }, { parent: surface }),
      doc.insertBlock("group", { members: [] }, { parent: surface }),
      doc.insertBlock("frame", {}, { parent: surface }),
      doc.insertBlock("connector", { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }, { parent: surface }),
    ];
    for (const id of ids) {
      doc.updateBlock(id, { textLinks: [link], bold: true });
      const before = doc.toJSON();
      expect(() => doc.updateBlock(id, { textLinks: [{ ...link, href: "data:text/html,x" }] })).toThrow();
      expect(doc.toJSON()).toEqual(before);
    }
    const text = doc.insertBlock("canvas-text", {}, { parent: surface });
    expect(() => doc.updateBlock(text, { textLinks: [link] })).toThrow();
    expect(validateDoc(withBlock("t1", { type: "canvas-text", attrs: { textLinks: [link] } })).length).toBeGreaterThan(
      0
    );
  });

  it("rejects title formatting on page frames and invalid group sizes", () => {
    for (const attrs of [{ bold: true }, { fontSize: 12 }, { textLinks: [link] }]) {
      const json = canvasDoc();
      json.blocks.pf1 = { type: "frame", attrs: { frameId: "f1", ...attrs } };
      expect(validateDoc(json).length).toBeGreaterThan(0);
      const doc = newDoc();
      expect(() => doc.insertBlock("frame", { frameId: "f1", ...attrs })).toThrow();
    }
    const doc = newDoc();
    const surface = doc.insertBlock("surface");
    for (const fontSize of [7, 513])
      expect(() => doc.insertBlock("group", { members: [], fontSize }, { parent: surface })).toThrow();
  });
});
