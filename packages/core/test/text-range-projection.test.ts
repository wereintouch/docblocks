import { describe, expect, it } from "vitest";

import { InvalidOperationError, UnknownBlockError, createDoc, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";
import { attach } from "../src/sync";
import { FakeProvider, deltaOf } from "./sync-attach.helpers";

const BOLD = { type: "bold" } as const;

function projectedRow() {
  const seed = createDoc({ id: "text-range-projection" });
  const table = seed.insertTable({ rows: [[[], [], []]] });
  const writer = loadDoc(seed.encode());
  const remover = loadDoc(seed.encode());
  const row = writer.insertTableRow(table);
  const [left, hidden, right] = writer.getChildren(row) as [string, string, string];
  const hiddenChild = writer.insertBlock("paragraph", undefined, { parent: hidden });
  const rightChild = writer.insertBlock("paragraph", undefined, { parent: right });
  writer.insertText(left, 0, "left");
  writer.insertText(hidden, 0, "kept", { italic: true });
  writer.insertText(hiddenChild, 0, "nested", { underline: true });
  writer.insertText(right, 0, "right");
  writer.insertText(rightChild, 0, "child");
  remover.removeTableColumn(table, 1);
  const removal = deltaOf(remover, writer);
  remover.applyUpdate(deltaOf(writer, remover));
  writer.applyUpdate(removal);
  const doc = loadDoc(writer.encode());
  expect(doc.getChildren(row)).toEqual([left, right]);
  expect(doc.getBlock(hidden)).toBeNull();
  expect(doc.getBlock(hiddenChild)).toBeNull();
  return { doc, remover, row, left, hidden, hiddenChild, right, rightChild };
}

describe("text ranges over projected table cells", () => {
  it("marks visible cells without changing retained runs revealed by undoing column removal", () => {
    const { doc, remover, row, left, hidden, hiddenChild, right } = projectedRow();

    doc.setMarkRange({ blockId: left, offset: 1 }, { blockId: right, offset: 2 }, BOLD);
    expect(doc.getRuns(left)).toEqual([
      { text: "l", marks: {} },
      { text: "eft", marks: { bold: true } },
    ]);
    expect(doc.getRuns(right)).toEqual([
      { text: "ri", marks: { bold: true } },
      { text: "ght", marks: {} },
    ]);

    remover.undo();
    doc.applyUpdate(deltaOf(remover, doc));
    expect(doc.getChildren(row)).toEqual([left, hidden, right]);
    expect(doc.getRuns(hidden)).toEqual([{ text: "kept", marks: { italic: true } }]);
    expect(doc.getRuns(hiddenChild)).toEqual([{ text: "nested", marks: { underline: true } }]);
  });

  it("trims visible text across a hidden cell without trying to remove that cell", () => {
    const { doc, row, left, right } = projectedRow();
    const from = { blockId: left, offset: 1 };

    expect(doc.deleteTextRange(from, { blockId: right, offset: 2 })).toEqual(from);

    expect(doc.getText(left)).toBe("l");
    expect(doc.getText(right)).toBe("ght");
    expect(doc.getChildren(row)).toEqual([left, right]);
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("rejects deletion of a visible cell in a full row without a partial write", () => {
    const { doc, row, left, right, rightChild } = projectedRow();
    const before = doc.encode();
    const wire = new FakeProvider();
    attach(doc, wire);
    wire.sent.length = 0;

    expect(() => doc.deleteTextRange({ blockId: left, offset: 1 }, { blockId: rightChild, offset: 2 })).toThrow(
      InvalidOperationError
    );

    expect(doc.getText(left)).toBe("left");
    expect(doc.getText(rightChild)).toBe("child");
    expect(doc.getChildren(row)).toEqual([left, right]);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(0);
    expect(doc.canUndo).toBe(false);
  });

  it.each(["hidden", "hiddenChild"] as const)("rejects %s as a range endpoint without writing", (endpoint) => {
    const fixture = projectedRow();
    const { doc, left, right } = fixture;
    const hidden = fixture[endpoint];
    const before = doc.encode();
    const wire = new FakeProvider();
    attach(doc, wire);
    wire.sent.length = 0;

    for (const [fromId, toId] of [
      [hidden, hidden],
      [left, hidden],
      [hidden, right],
    ] as const) {
      const from = { blockId: fromId, offset: 1 };
      const to = { blockId: toId, offset: 2 };
      expect(() => doc.setMarkRange(from, to, BOLD)).toThrow(UnknownBlockError);
      expect(() => doc.deleteTextRange(from, to)).toThrow(UnknownBlockError);
    }

    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(0);
    expect(doc.canUndo).toBe(false);
  });
});
