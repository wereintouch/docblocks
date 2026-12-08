import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";

describe("moveBlock frame context", () => {
  it.each(["page reference", "named canvas frame", "unnamed canvas frame"])(
    "rejects moving a %s across contexts without writing",
    (kind) => {
      const seed = createDoc({ id: "root" });
      const surface = seed.insertBlock("surface");
      const onPage = kind === "page reference";
      const frame = onPage
        ? seed.insertBlock("frame", { frameId: "ref" })
        : seed.insertBlock("frame", kind === "named canvas frame" ? { title: "Frame" } : {}, { parent: surface });
      const doc = loadDoc(seed.encode());
      const before = doc.encode();
      let updates = 0;
      doc.raw.on("update", () => updates++);
      expect(() => doc.moveBlock(frame, onPage ? surface : "root", 0)).toThrow(InvalidAttrsError);
      expect(updates).toBe(0);
      expect(doc.canUndo).toBe(false);
      expect(doc.encode()).toEqual(before);
      expect(validateDoc(doc.toJSON())).toEqual([]);
    }
  );

  it("allows a page reorder and moving a canvas frame between surfaces", () => {
    const doc = createDoc({ id: "root" });
    const first = doc.insertBlock("surface");
    const second = doc.insertBlock("surface");
    const canvas = doc.insertBlock("frame", { title: "Title" }, { parent: first });
    const page = doc.insertBlock("frame", { frameId: canvas });
    doc.moveBlock(page, "root", 0);
    doc.moveBlock(canvas, second, 0);
    expect(doc.getChildren("root")).toEqual([page, first, second]);
    expect(doc.getChildren(first)).toEqual([]);
    expect(doc.getChildren(second)).toEqual([canvas]);
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });
});
