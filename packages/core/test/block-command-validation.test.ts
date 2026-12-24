import { describe, expect, it } from "vitest";

import { InvalidAttrsError, InvalidOperationError, createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import { attach } from "../src/sync";
import { CREATED_AT, FakeProvider } from "./sync-attach.helpers";

function recordWrites(doc: Doc): FakeProvider {
  const provider = new FakeProvider();
  attach(doc, provider);
  provider.sent.length = 0;
  return provider;
}

function shortRow(firstColumn: "a" | "b" = "b") {
  return fromJSON({
    v: 1,
    id: "d",
    title: "",
    createdAt: CREATED_AT,
    blocks: {
      d: { type: "root", children: ["table"] },
      table: { type: "table", columnOrder: ["a", "b", "c"], children: ["row"] },
      row: { type: "table-row", children: ["left", "right"] },
      left: { type: "table-cell", attrs: { columnId: firstColumn }, children: [], content: [] },
      right: { type: "table-cell", attrs: { columnId: "c" }, children: [], content: [] },
    },
  });
}

describe("insertBlock table structure", () => {
  it("fills the free column in a short row without changing its existing bindings", () => {
    const doc = shortRow();
    const newCell = doc.insertBlock("table-cell", undefined, { parent: "row" });
    expect(doc.getChildren("row")).toEqual([newCell, "left", "right"]);
    expect(doc.getBlock(newCell)).toMatchObject({ attrs: { columnId: "a" } });
    expect(doc.getBlock("left")).toMatchObject({ attrs: { columnId: "b" } });
    expect(doc.getBlock("right")).toMatchObject({ attrs: { columnId: "c" } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
    expect(loadDoc(doc.encode()).toJSON()).toEqual(doc.toJSON());
  });

  it("appends to a trailing free column when no sibling is specified", () => {
    const doc = shortRow();
    doc.removeBlock("right");
    const newCell = doc.insertBlock("table-cell", undefined, { parent: "row" });
    expect(doc.getChildren("row")).toEqual(["left", newCell]);
    expect(doc.getBlock(newCell)).toMatchObject({ attrs: { columnId: "c" } });
    expect(doc.getBlock("left")).toMatchObject({ attrs: { columnId: "b" } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("uses the free column immediately after an explicit sibling when one fits", () => {
    const doc = shortRow("a");
    const newCell = doc.insertBlock("table-cell", undefined, { parent: "row", after: "left" });
    expect(doc.getChildren("row")).toEqual(["left", newCell, "right"]);
    expect(doc.getBlock(newCell)).toMatchObject({ attrs: { columnId: "b" } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("rejects an explicit sibling position with no free column before writing", () => {
    const doc = shortRow();
    const before = doc.toJSON();
    const wire = recordWrites(doc);
    expect(() => doc.insertBlock("table-cell", undefined, { parent: "row", after: "left" })).toThrow(
      InvalidOperationError
    );
    expect(doc.toJSON()).toEqual(before);
    expect(wire.sent).toHaveLength(0);
    expect(doc.canUndo).toBe(false);
  });

  it.each([{ cols: 1, columnWidths: [120, 240] }, { cols: 2, columnWidths: [120] }, { columnWidths: [120, 240] }])(
    "rejects a width count that does not match the initial column count: %j",
    (attrs) => {
      const doc = createDoc({ id: "d", createdAt: CREATED_AT });
      const before = doc.toJSON();
      const wire = recordWrites(doc);
      expect(() => doc.insertBlock("table", attrs)).toThrow(InvalidAttrsError);
      expect(doc.toJSON()).toEqual(before);
      expect(wire.sent).toHaveLength(0);
      expect(doc.canUndo).toBe(false);
    }
  );
});

describe("moveBlock at its current position", () => {
  it.each([1, 2])("leaves the document and history untouched for pre-move index %i", (index) => {
    const seed = createDoc({ id: "d", createdAt: CREATED_AT });
    seed.insertBlock("paragraph");
    const middle = seed.insertBlock("paragraph");
    seed.insertBlock("paragraph");
    const doc = loadDoc(seed.encode());
    const before = doc.encode();
    const wire = recordWrites(doc);

    doc.moveBlock(middle, doc.meta.id, index);

    expect(wire.sent).toHaveLength(0);
    expect(doc.canUndo).toBe(false);
    expect(doc.encode()).toEqual(before);
  });
});

function tableRange(cols = 2, target: "paragraph" | "table-cell" = "paragraph", separateRows = false) {
  const seed = createDoc({ id: "d", createdAt: CREATED_AT });
  const table = seed.insertBlock("table", { cols });
  const row = seed.insertBlock("table-row", undefined, { parent: table });
  if (separateRows) seed.insertBlock("table-cell", undefined, { parent: row });
  const fromCell = seed.insertBlock("table-cell", undefined, { parent: row });
  const toRow = separateRows ? seed.insertBlock("table-row", undefined, { parent: table }) : row;
  const toCell = seed.insertBlock("table-cell", undefined, { parent: toRow });
  if (separateRows) seed.insertBlock("table-cell", undefined, { parent: toRow });
  const from = seed.insertBlock("paragraph", undefined, { parent: fromCell });
  const to = target === "paragraph" ? seed.insertBlock("paragraph", undefined, { parent: toCell }) : toCell;
  seed.insertText(from, 0, "abcd");
  seed.insertText(to, 0, "wxyz");
  return { doc: loadDoc(seed.encode()), table, row, toRow, fromCell, toCell, from, to };
}

describe("deleteTextRange across cells", () => {
  it.each([
    { target: "paragraph", offset: 2 },
    { target: "table-cell", offset: 4 },
  ] as const)("rejects before writing when deleting a full row's cell at a $target endpoint", ({ target, offset }) => {
    const { doc, row, fromCell, toCell, from, to } = tableRange(2, target);
    const before = doc.encode();
    const wire = recordWrites(doc);

    expect(() => doc.deleteTextRange({ blockId: from, offset: 2 }, { blockId: to, offset })).toThrow(
      InvalidOperationError
    );

    expect(doc.getText(from)).toBe("abcd");
    expect(doc.getText(to)).toBe("wxyz");
    expect(doc.getChildren(row)).toEqual([fromCell, toCell]);
    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(0);
    expect(doc.canUndo).toBe(false);
  });

  it("trims text in a full row when neither cell has to be removed", () => {
    const { doc, row, fromCell, toCell, from, to } = tableRange(2, "table-cell");
    const before = doc.toJSON();
    const wire = recordWrites(doc);

    expect(doc.deleteTextRange({ blockId: from, offset: 2 }, { blockId: to, offset: 2 })).toEqual({
      blockId: from,
      offset: 2,
    });
    expect(doc.getText(from)).toBe("ab");
    expect(doc.getText(to)).toBe("yz");
    expect(doc.getChildren(row)).toEqual([fromCell, toCell]);
    expect(wire.sent).toHaveLength(1);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
    expect(doc.canUndo).toBe(false);
  });

  it("preserves subtree deletion when a cell can be removed from a short row", () => {
    const { doc, row, fromCell, toCell, from, to } = tableRange(3);
    doc.deleteTextRange({ blockId: from, offset: 2 }, { blockId: to, offset: 2 });
    expect(doc.getText(from)).toBe("ab");
    expect(doc.getChildren(row)).toEqual([fromCell]);
    expect(doc.getBlock(toCell)).toBeNull();
    expect(doc.getBlock(to)).toBeNull();
  });

  it("does not check cell removal guards for cells already removed with their row", () => {
    const { doc, table, row, toRow, toCell, from, to } = tableRange(2, "paragraph", true);
    doc.deleteTextRange({ blockId: from, offset: 2 }, { blockId: to, offset: 2 });
    expect(doc.getText(from)).toBe("ab");
    expect(doc.getChildren(table)).toEqual([row]);
    expect(doc.getBlock(toRow)).toBeNull();
    expect(doc.getBlock(toCell)).toBeNull();
    expect(doc.getBlock(to)).toBeNull();
  });
});
