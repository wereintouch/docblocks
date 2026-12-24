// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { normalizeGrid } from "../src/canvas/canvas-view/normalize-grid";
import { snapBox } from "../src/canvas/grid";
import { dissolveGroup, makeGroup } from "../src/canvas/insert";
import { knownBlocks } from "../src/state";
import { seededDoc } from "./canvas-groups.helpers";

describe("group geometry and bound connectors", () => {
  it("encloses off-origin members on the grid in one undo step", () => {
    const { doc, a, b } = seededDoc(false);
    const boxes = [
      { x: 113, y: -67, w: 42, h: 31 },
      { x: 172, y: -25, w: 35, h: 28 },
    ];
    doc.setGeometry(a, boxes[0]!);
    doc.setGeometry(b, boxes[1]!);
    const created = makeGroup(doc, [a, b])!;
    const geometry = doc.getBlock(created)!.geometry!;
    expect(geometry).toEqual({ x: 140, y: -50, w: 100, h: 80 });
    expect(snapBox(geometry)).toEqual(geometry);
    const patches = normalizeGrid(knownBlocks(doc.toJSON().blocks), doc.meta.id, doc.getChildren(doc.meta.id));
    expect(patches.find((patch) => patch.id === created)).toBeUndefined();
    for (const box of boxes) {
      expect(geometry.x - geometry.w / 2).toBeLessThanOrEqual(box.x - box.w / 2);
      expect(geometry.y - geometry.h / 2).toBeLessThanOrEqual(box.y - box.h / 2);
      expect(geometry.x + geometry.w / 2).toBeGreaterThanOrEqual(box.x + box.w / 2);
      expect(geometry.y + geometry.h / 2).toBeGreaterThanOrEqual(box.y + box.h / 2);
    }
    doc.undo();
    expect(doc.getBlock(created)).toBeNull();
    expect(doc.getBlock(a)?.geometry).toEqual(boxes[0]);
    expect(doc.getBlock(b)?.geometry).toEqual(boxes[1]);
  });

  it("includes the visible default box of a member without stored geometry", () => {
    const { doc, a } = seededDoc(false);
    const unplaced = doc.insertBlock("shape", { variant: "rect" }, { parent: doc.getChildren(doc.meta.id)[0]! });
    const created = makeGroup(doc, [a, unplaced])!;
    expect(doc.getBlock(created)?.geometry).toEqual({ x: -50, y: -10, w: 200, h: 140 });
  });

  it("detaches only local group endpoints at their resolved edges in one undo step", () => {
    const { doc, a, b, group } = seededDoc(true);
    const parent = doc.getChildren(doc.meta.id)[0]!;
    const first = doc.insertBlock(
      "connector",
      { start: { blockId: group!, port: "north", portT: 0.25 }, end: { blockId: a } },
      { parent }
    );
    const second = doc.insertBlock("connector", { start: { x: 400, y: 0 }, end: { blockId: group! } }, { parent });
    const both = doc.insertBlock(
      "connector",
      { start: { blockId: group!, port: "west", portT: 0.75 }, end: { blockId: group!, port: "south", portT: 0.25 } },
      { parent }
    );
    const unrelated = doc.insertBlock(
      "connector",
      { start: { blockId: group!, docId: "another-doc" }, end: { blockId: b } },
      { parent }
    );
    const lines = [first, second, both, unrelated];
    const before = lines.map((id) => doc.getBlock(id));
    expect(dissolveGroup(doc, group!)).toBe(true);
    const endpoints = (id: string) => {
      const block = doc.getBlock(id);
      if (block?.type !== "connector") throw new Error("Expected connector");
      return { start: block.attrs.start, end: block.attrs.end };
    };
    expect(endpoints(first)).toEqual({ start: { x: -100, y: -120, port: "north" }, end: { blockId: a } });
    expect(endpoints(second)).toEqual({ start: { x: 400, y: 0 }, end: { x: 200, y: 0, port: "east" } });
    expect(endpoints(both)).toEqual({
      start: { x: -200, y: 60, port: "west" },
      end: { x: -100, y: 120, port: "south" },
    });
    expect(endpoints(unrelated)).toEqual({ start: { blockId: group, docId: "another-doc" }, end: { blockId: b } });
    doc.undo();
    expect(doc.getBlock(group!)).not.toBeNull();
    expect(lines.map((id) => doc.getBlock(id))).toEqual(before);
  });

  it("detaches a plain orthogonal reference at the painted mid-edge, not the diagonal projection", () => {
    const { doc, a, group } = seededDoc(true);
    doc.setGeometry(a, { x: 360, y: 120, w: 80, h: 60 });
    const line = doc.insertBlock(
      "connector",
      { variant: "orthogonal", start: { blockId: a }, end: { blockId: group! } },
      { parent: doc.getChildren(doc.meta.id)[0]! }
    );
    dissolveGroup(doc, group!);
    expect(doc.getBlock(line)).toMatchObject({ attrs: { start: { blockId: a }, end: { x: 200, y: 0, port: "east" } } });
  });

  it("leaves ordinary group removal's endpoint policy unchanged", () => {
    const { doc, a, group } = seededDoc(true);
    const parent = doc.getChildren(doc.meta.id)[0]!;
    const start = { blockId: group!, port: "north" as const };
    const connector = doc.insertBlock("connector", { start, end: { blockId: a } }, { parent });
    doc.removeBlock(group!);
    expect(doc.getBlock(connector)).toMatchObject({ attrs: { start } });
  });
});
