import { describe, expect, it } from "vitest";

import { InvalidGeometryError, InvalidOperationError, createDoc, loadDoc } from "../src/core";

describe("document creation validation", () => {
  it("rejects an empty document id", () => {
    expect(() => createDoc({ id: "" })).toThrow(InvalidOperationError);
  });

  it("rejects an invalid creation timestamp", () => {
    expect(() => createDoc({ id: "doc", createdAt: "not-a-date" })).toThrow(InvalidOperationError);
  });

  it("loads an edited document created with a valid timestamp", () => {
    const doc = createDoc({ id: "doc", createdAt: "2026-01-01T00:00:00Z" });
    const block = doc.insertBlock("paragraph");
    doc.insertText(block, 0, "hello");
    expect(loadDoc(doc.encode()).toJSON()).toEqual(doc.toJSON());
  });
});

describe("geometry patch validation", () => {
  it("rejects unknown numeric fields without changing state, updates, or undo history", () => {
    const doc = createDoc({ id: "doc" });
    const block = doc.insertBlock("paragraph");
    doc.setGeometry(block, { x: 0, y: 0, w: 100, h: 50 });
    const before = doc.toJSON();
    let updates = 0;
    doc.raw.on("update", () => updates++);
    const patch = { x: 10, depth: 2 };

    expect(() => doc.setGeometry(block, patch)).toThrow(InvalidGeometryError);
    expect(doc.toJSON()).toEqual(before);
    expect(updates).toBe(0);
    doc.undo();
    expect(doc.getBlock(block)).toEqual({ type: "paragraph" });
  });

  it("ignores inherited geometry when merging and writing a patch", () => {
    const doc = createDoc({ id: "doc" });
    const block = doc.insertBlock("paragraph");
    doc.setGeometry(block, { x: 0, y: 0, w: 100, h: 50 });
    const patch = Object.assign(Object.create({ w: -1 }), { x: 10 });

    doc.setGeometry(block, patch);
    expect(doc.getBlock(block)).toEqual({ type: "paragraph", geometry: { x: 10, y: 0, w: 100, h: 50 } });
  });

  it("does not use inherited fields to complete geometry on a new block", () => {
    const doc = createDoc({ id: "doc" });
    const block = doc.insertBlock("paragraph");
    const before = doc.toJSON();
    let updates = 0;
    doc.raw.on("update", () => updates++);
    const patch = Object.assign(Object.create({ w: -1, h: 50 }), { x: 10, y: 0 });

    expect(() => doc.setGeometry(block, patch)).toThrow(InvalidGeometryError);
    expect(doc.toJSON()).toEqual(before);
    expect(updates).toBe(0);
  });

  it("reads an own getter once and writes the validated value", () => {
    const doc = createDoc({ id: "doc" });
    const block = doc.insertBlock("paragraph");
    doc.setGeometry(block, { x: 0, y: 0, w: 100, h: 50 });
    let reads = 0;
    const patch = {
      get w() {
        return ++reads === 1 ? 20 : -1;
      },
    };

    doc.setGeometry(block, patch);
    expect(reads).toBe(1);
    expect(doc.getBlock(block)).toEqual({ type: "paragraph", geometry: { x: 0, y: 0, w: 20, h: 50 } });
  });

  it("rejects unknown own keys even when non-enumerable or undefined", () => {
    const doc = createDoc({ id: "doc" });
    const block = doc.insertBlock("paragraph");
    doc.setGeometry(block, { x: 0, y: 0, w: 100, h: 50 });
    const undefinedPatch = { x: 10, depth: undefined };
    const hiddenPatch = { x: 10 };
    Object.defineProperty(hiddenPatch, "hidden", { value: 2 });
    expect(() => doc.setGeometry(block, undefinedPatch)).toThrow(InvalidGeometryError);
    expect(() => doc.setGeometry(block, hiddenPatch)).toThrow(InvalidGeometryError);
    expect(doc.getBlock(block)).toEqual({ type: "paragraph", geometry: { x: 0, y: 0, w: 100, h: 50 } });
  });
});
