import { describe, expect, it } from "vitest";

import { DocBlocksError, createDoc, openDoc } from "../src/core";
import type { Doc, InsertBlockPosition } from "../src/core";
import type { TableInput } from "../src/core/commands/table/input";

const valid: TableInput = { rows: [[[{ text: "good", marks: {} }], [{ text: "also good", marks: {} }]]] };

function expectRejectedWithoutWrites(doc: Doc, input: TableInput, at?: InsertBlockPosition): void {
  const before = doc.toJSON();
  const timestamp = doc.lastUpdatedAt;
  const encoded = doc.encode();
  const undo = doc.canUndo;
  const redo = doc.canRedo;
  let updates = 0;
  doc.raw.on("update", () => updates++);
  expect(() => doc.insertTable(input, at)).toThrow(DocBlocksError);
  expect(doc.toJSON()).toEqual(before);
  expect(doc.lastUpdatedAt).toBe(timestamp);
  expect(doc.encode()).toEqual(encoded);
  expect(doc.canUndo).toBe(undo);
  expect(doc.canRedo).toBe(redo);
  expect(updates).toBe(0);
}

describe("insertTable prevalidation", () => {
  it.each([
    ["missing parent", { parent: "missing" }],
    ["missing after sibling", { after: "missing" }],
    ["existing explicit id", { id: "doc" }],
  ])("rejects %s without writing", (_name, at) => {
    expectRejectedWithoutWrites(createDoc({ id: "doc" }), valid, at);
  });

  it("rejects invalid marks in a late cell without writing", () => {
    const bad = { rows: [[[{ text: "good", marks: {} }], [{ text: "bad", marks: { bold: false } }]]] };
    expectRejectedWithoutWrites(createDoc({ id: "doc" }), bad as unknown as TableInput);
  });

  it.each([
    { row: 0, col: 1, rowspan: 2, colspan: 1 },
    { row: 0, col: 0, rowspan: 1, colspan: 3 },
    { row: 0, col: 0, rowspan: 0, colspan: 2 },
  ])("rejects an invalid span without writing: %o", (merge) => {
    expectRejectedWithoutWrites(createDoc({ id: "doc" }), { ...valid, merges: [merge] });
  });

  it("rejects content in a covered cell without writing", () => {
    expectRejectedWithoutWrites(createDoc({ id: "doc" }), {
      ...valid,
      merges: [{ row: 0, col: 0, rowspan: 1, colspan: 2 }],
    });
  });

  it("rejects a collision at the last generated paragraph id before any write", () => {
    let calls = 0;
    const doc = createDoc({ id: "doc", generateId: () => (++calls === 8 ? "id5" : `id${calls}`) });
    expectRejectedWithoutWrites(doc, valid);
    expect(calls).toBe(8);
  });

  it("preserves the unopened document edit guard", () => {
    expectRejectedWithoutWrites(openDoc({ id: "doc" }), valid);
  });
});
