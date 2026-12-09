import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { copyCanvasItems, pasteCanvasItems } from "../src/canvas/clipboard";

describe("canvas clipboard connector routes", () => {
  it("translates waypoints and both sector axes with the pasted group", () => {
    const doc = createDoc({ id: "clipboard-routes", createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 40, h: 40 });
    const connector = doc.insertBlock(
      "connector",
      {
        start: { blockId: shape },
        end: { x: 90, y: 30, port: "east" },
        points: [[10, 20]],
        sectors: [
          { axis: "h", offset: 20, from: [10, 20], to: [30, 20] },
          { axis: "v", offset: 30, from: [30, 20], to: [30, 40] },
        ],
        label: "route",
      },
      { parent: surface }
    );
    const clip = copyCanvasItems(doc, [shape, connector]);
    expect(clip).not.toBeNull();
    const ids = pasteCanvasItems(doc, clip!, surface, { x: 100, y: 200 });
    expect(ids).not.toBeNull();
    const copied = ids!.map((id) => doc.getBlock(id)).find((block) => block?.type === "connector");
    if (copied?.type !== "connector") throw new Error("Missing connector");
    expect(copied.attrs.end).toEqual({ x: 190, y: 230, port: "east" });
    expect(copied.attrs.points).toEqual([[110, 220]]);
    expect(copied.attrs.sectors).toEqual([
      { axis: "h", offset: 220, from: [110, 220], to: [130, 220] },
      { axis: "v", offset: 130, from: [130, 220], to: [130, 240] },
    ]);
    expect(copied.attrs.label).toBe("route");
    const original = doc.getBlock(connector);
    if (original?.type !== "connector") throw new Error("Missing original connector");
    expect(original.attrs.points).toEqual([[10, 20]]);
  });
});
