import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import { endpointPointOf } from "../src/canvas/geometry/utils/geometry";
import { connectorPath } from "../src/canvas/geometry/utils/route";

const session = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

describe("legacy connector grid geometry", () => {
  it("snaps both horizontal and vertical elbow candidates", () => {
    const origin = { x: 0, y: 0, w: 40, h: 40 };
    const horizontal = connectorPath(origin, { x: 90, y: 40, w: 40, h: 40 }, "orthogonal");
    const vertical = connectorPath(origin, { x: 40, y: 90, w: 40, h: 40 }, "orthogonal");
    expect(horizontal.points[1]?.x).toBe(50);
    expect(vertical.points[1]?.y).toBe(50);
  });

  it("renders coincident legacy refs with a nonempty route", () => {
    const doc = createDoc({ id: "coincident" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(a, { x: 0, y: 0, w: 40, h: 40 });
    doc.setGeometry(b, { x: 0, y: 0, w: 40, h: 40 });
    const id = doc.insertBlock(
      "connector",
      { start: { blockId: a }, end: { blockId: b }, variant: "orthogonal" },
      { parent: surface }
    );
    const children = doc.getChildren(surface);
    const blocks = Object.fromEntries(children.map((child) => [child, doc.getBlock(child)!]));
    const connector = doc.getBlock(id);
    if (connector?.type !== "connector") throw new Error("connector missing");
    const line = connectorLineGeometryOf(id, connector, children, blocks, session);
    expect(line?.points.length).toBeGreaterThanOrEqual(2);
    expect(line?.startDraw).toMatchObject({ x: 20, y: 0 });
  });

  it("resolves a mixed orthogonal connector without writing its automatic ref", () => {
    const doc = createDoc({ id: "mixed" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    const id = doc.insertBlock(
      "connector",
      { start: { blockId: shape }, end: { x: 200, y: 50 }, variant: "orthogonal" },
      { parent: surface }
    );
    const children = doc.getChildren(surface);
    const blocks = Object.fromEntries(children.map((child) => [child, doc.getBlock(child)!]));
    const connector = doc.getBlock(id);
    if (connector?.type !== "connector") throw new Error("connector missing");
    const before = JSON.stringify(doc.getBlock(id));
    const line = connectorLineGeometryOf(id, connector, children, blocks, session);
    expect(line?.startDraw).toEqual({ x: 50, y: 10, nx: 1, ny: 0 });
    expect(line?.points.every(({ x, y }) => x % 10 === 0 && y % 10 === 0)).toBe(true);
    expect(JSON.stringify(doc.getBlock(id))).toBe(before);
  });

  it("snaps automatic anchors on aligned boxes without changing refs, but preserves legacy boxes", () => {
    const doc = createDoc({ id: "anchors" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    const children = doc.getChildren(surface);
    const ref = { blockId: shape };
    let blocks = Object.fromEntries(children.map((child) => [child, doc.getBlock(child)!]));
    expect(endpointPointOf(ref, children, blocks, { x: 200, y: 53 })).toEqual({ x: 50, y: 10, nx: 1, ny: 0 });
    expect(ref).toEqual({ blockId: shape });
    doc.setGeometry(shape, { x: 1, y: 0, w: 100, h: 60 });
    blocks = Object.fromEntries(children.map((child) => [child, doc.getBlock(child)!]));
    expect(endpointPointOf(ref, children, blocks, { x: 201, y: 53 })).toEqual({ x: 51, y: 13.25, nx: 1, ny: 0 });
  });
});
