import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";

describe("insertBlock frame context", () => {
  it("rejects invalid page and canvas frames without writing", () => {
    const seed = createDoc({ id: "root" });
    const surface = seed.insertBlock("surface");
    const doc = loadDoc(seed.encode());
    const before = doc.encode();
    expect(() => doc.insertBlock("frame")).toThrow(InvalidAttrsError);
    expect(() => doc.insertBlock("frame", { frameId: undefined })).toThrow(InvalidAttrsError);
    expect(() => doc.insertBlock("frame", { frameId: "ref", title: "Label" })).toThrow(InvalidAttrsError);
    expect(() => doc.insertBlock("frame", { frameId: "ref" }, { parent: surface })).toThrow(InvalidAttrsError);
    expect(doc.encode()).toEqual(before);
    expect(doc.canUndo).toBe(false);
  });

  it("accepts a titled canvas frame and a page frame that references it", () => {
    const doc = createDoc({ id: "root" });
    const surface = doc.insertBlock("surface");
    const canvas = doc.insertBlock("frame", { title: "Label" }, { parent: surface });
    const page = doc.insertBlock("frame", { frameId: canvas });
    expect(doc.getChildren(surface)).toEqual([canvas]);
    expect(doc.getBlock(page)).toEqual({ type: "frame", attrs: { frameId: canvas } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });
});
