import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

function expectRejected(doc: Doc, edit: () => void): void {
  const before = doc.encode();
  expect(edit).toThrow(InvalidAttrsError);
  expect(doc.encode()).toEqual(before);
  expect(doc.canUndo).toBe(false);
}

describe("frame context after editing a block", () => {
  it("rejects a title on a page reference and a reference on a canvas frame", () => {
    const seed = createDoc();
    const surface = seed.insertBlock("surface");
    const canvas = seed.insertBlock("frame", {}, { parent: surface });
    const page = seed.insertBlock("frame", { frameId: canvas });
    const doc = loadDoc(seed.encode());
    expectRejected(doc, () => doc.updateBlock(page, { title: "Wrong context" }));
    expectRejected(doc, () => doc.updateBlock(canvas, { frameId: page }));
    doc.updateBlock(page, { frameId: "another-frame" });
    expect(doc.getBlock(page)).toEqual({ type: "frame", attrs: { frameId: "another-frame" } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("does not remove a required page reference but can remove a canvas title", () => {
    const seed = createDoc();
    const surface = seed.insertBlock("surface");
    const canvas = seed.insertBlock("frame", { title: "Canvas" }, { parent: surface });
    const page = seed.insertBlock("frame", { frameId: canvas });
    const doc = loadDoc(seed.encode());
    expectRejected(doc, () => doc.removeBlockAttr(page, "frameId"));
    doc.removeBlockAttr(canvas, "title");
    expect(doc.getBlock(canvas)).toEqual({ type: "frame", attrs: { zIndex: 1 } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("validates the final attributes when changing another block into a frame", () => {
    const seed = createDoc();
    const page = seed.insertBlock("divider");
    const titled = seed.insertBlock("embed", {
      kind: "iframe",
      src: "https://example.com/preview",
      title: "Inherited",
    });
    const surface = seed.insertBlock("surface");
    const canvas = seed.insertBlock("divider", undefined, { parent: surface });
    const doc = loadDoc(seed.encode());
    expectRejected(doc, () => doc.changeBlockType(page, "frame"));
    expectRejected(doc, () => doc.changeBlockType(titled, "frame", { frameId: canvas }));
    expectRejected(doc, () => doc.changeBlockType(canvas, "frame", { frameId: page }));
    doc.changeBlockType(canvas, "frame", { title: "Canvas" });
    doc.changeBlockType(page, "frame", { frameId: canvas });
    expect(doc.getBlock(page)).toEqual({ type: "frame", attrs: { frameId: canvas } });
    expect(doc.getBlock(canvas)).toEqual({ type: "frame", attrs: { title: "Canvas", zIndex: 1 } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });
});
