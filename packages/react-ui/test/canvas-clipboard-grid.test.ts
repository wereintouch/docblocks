import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { copyCanvasItems, pasteCanvasItems } from "../src/canvas/clipboard";

describe("canvas clipboard grid layout", () => {
  it("normalizes boxes before calculating one snapped translation and preserves pen strokes", () => {
    const doc = createDoc({ id: "paste-grid", createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "ellipse" }, { parent: surface });
    const pen = doc.insertBlock(
      "shape",
      {
        variant: "rect",
        points: [
          [1, 2],
          [13, 17],
        ],
      },
      { parent: surface }
    );
    doc.setGeometry(a, { x: 4, y: 1, w: 31, h: 31 });
    doc.setGeometry(b, { x: 46, y: 1, w: 49, h: 31 });
    doc.setGeometry(pen, { x: 80, y: 0, w: 13, h: 17 });
    const clip = copyCanvasItems(doc, [a, b, pen])!;
    const ids = pasteCanvasItems(doc, clip, surface, { x: 201, y: 98 })!;
    const boxes = ids.map((id) => doc.getBlock(id)?.geometry);
    expect(boxes).toEqual([
      { x: 170, y: 100, w: 40, h: 40 },
      { x: 220, y: 100, w: 40, h: 40 },
      { x: 250, y: 100, w: 13, h: 17 },
    ]);
    const copiedPen = doc.getBlock(ids[2]!);
    expect(copiedPen?.type === "shape" && copiedPen.attrs?.points).toEqual([
      [1, 2],
      [13, 17],
    ]);
  });

  it("keeps one translation for on-grid items with an off-grid union center", () => {
    const doc = createDoc({ id: "paste-relative", createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "ellipse" }, { parent: surface });
    doc.setGeometry(a, { x: 0, y: 0, w: 40, h: 40 });
    doc.setGeometry(b, { x: 50, y: 20, w: 40, h: 40 });
    const ids = pasteCanvasItems(doc, copyCanvasItems(doc, [a, b])!, surface, { x: 123, y: 67 })!;
    expect(ids.map((id) => doc.getBlock(id)?.geometry)).toEqual([
      { x: 100, y: 60, w: 40, h: 40 },
      { x: 150, y: 80, w: 40, h: 40 },
    ]);
  });

  it("snaps connector routes and recalculates internal ports for normalized dimensions", () => {
    const doc = createDoc({ id: "paste-connectors", createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 51, h: 51 });
    const line = doc.insertBlock(
      "connector",
      {
        start: { blockId: shape, port: "east", portT: 0.3 },
        end: { x: 83, y: 17, port: "west" },
        points: [[23, 17]],
        sectors: [{ axis: "h", offset: 17, from: [23, 17], to: [83, 17] }],
      },
      { parent: surface }
    );
    const ids = pasteCanvasItems(doc, copyCanvasItems(doc, [shape, line])!, surface, { x: 103, y: 197 })!;
    const copied = doc.getBlock(ids[1]!);
    if (copied?.type !== "connector") throw new Error("Missing connector");
    expect(copied.attrs.start).toEqual({ blockId: ids[0], port: "east", portT: 1 / 3 });
    expect(copied.attrs.end).toEqual({ x: 180, y: 220, port: "west" });
    expect(copied.attrs.points).toEqual([[120, 220]]);
    expect(copied.attrs.sectors).toEqual([{ axis: "h", offset: 220, from: [120, 220], to: [180, 220] }]);
  });

  it("moves an item with missing geometry using its default box", () => {
    const doc = createDoc({ id: "paste-default", createdAt: "2026-10-10T00:00:00.000Z" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const clip = copyCanvasItems(doc, [shape])!;
    const id = pasteCanvasItems(doc, clip, surface, { x: 103, y: 207 })![0]!;
    expect(doc.getBlock(id)?.geometry).toEqual({ x: 100, y: 210, w: 100, h: 100 });
  });
});
