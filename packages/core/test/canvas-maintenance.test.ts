import { describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "../src/core";
import { attach } from "../src/sync";
import { FakeProvider } from "./sync-attach.helpers";

function scene() {
  const seed = createDoc();
  const surface = seed.insertBlock("surface");
  const shape = seed.insertBlock("shape", { variant: "rect" }, { parent: surface });
  seed.setGeometry(shape, { x: 7, y: 0, w: 80, h: 40 });
  const line = seed.insertBlock("connector", { start: { blockId: shape }, end: { x: 14, y: 0 } }, { parent: surface });
  return { doc: loadDoc(seed.encode()), shape, line };
}

describe("canvas maintenance", () => {
  it("sends one update without recording history or discarding redo", () => {
    const { doc, shape, line } = scene();
    const peer = loadDoc(doc.encode());
    doc.setTitle("first");
    doc.setTitle("second");
    doc.undo();
    const wire = new FakeProvider();
    attach(doc, wire);
    const patches = [
      { id: shape, geometry: { x: 10 } },
      { id: line, attrs: { end: { x: 10, y: 0 } } },
    ];
    const count = wire.sent.length;
    doc.applyMaintenancePatches(patches);
    expect(wire.sent).toHaveLength(count + 1);
    for (const update of wire.sent) peer.applyUpdate(update);
    expect(peer.toJSON()).toEqual(doc.toJSON());
    const bytes = doc.encode();
    doc.applyMaintenancePatches(patches);
    expect(doc.encode()).toEqual(bytes);
    expect(wire.sent).toHaveLength(count + 1);
    doc.redo();
    expect(doc.meta.title).toBe("second");
    doc.setGeometry(shape, { x: 40 });
    doc.undo();
    expect(doc.getBlock(shape)?.geometry?.x).toBe(10);
  });

  it("validates every patch before changing any block", () => {
    const { doc, shape, line } = scene();
    const before = doc.encode();
    expect(() =>
      doc.applyMaintenancePatches([
        { id: shape, geometry: { x: 10 } },
        { id: line, attrs: { end: { portT: 3 } } },
      ])
    ).toThrow();
    expect(doc.encode()).toEqual(before);
    expect(doc.canUndo).toBe(false);
  });
});
