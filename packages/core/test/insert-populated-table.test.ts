import { describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "../src/core";
import type { TableInput } from "../src/core/commands/table/input";
import { validateDoc } from "../src/schema";

const input: TableInput = {
  rows: [
    [
      [
        { text: "bold", marks: { bold: true } },
        { text: " plain", marks: {} },
        { text: "\n", marks: {} },
      ],
      [],
    ],
    [[{ text: "other", marks: { italic: true } }], [{ text: "last", marks: {} }]],
  ],
};

function newDoc() {
  let id = 0;
  return createDoc({ id: "doc", createdAt: "2026-01-01T00:00:00Z", generateId: () => `id${++id}` });
}

describe("insertTable", () => {
  it("matches the public block and text commands, including generated ID order and mark transitions", () => {
    const expected = newDoc();
    const table = expected.insertBlock("table", { cols: 2 });
    for (const cells of input.rows) {
      const row = expected.insertBlock("table-row", undefined, { parent: table });
      for (const runs of cells) {
        const cell = expected.insertBlock("table-cell", undefined, { parent: row });
        const paragraph = expected.insertBlock("paragraph", undefined, { parent: cell });
        let offset = 0;
        for (const run of runs) {
          expected.insertText(paragraph, offset, run.text, run.marks);
          offset += run.text.length;
        }
      }
    }

    const actual = newDoc();
    expect(actual.insertTable(input)).toBe(table);
    expect(actual.toJSON()).toEqual(expected.toJSON());
    expect(table).toBe("id1");
    expect(actual.toJSON().blocks[table]).toMatchObject({ columnOrder: ["id2", "id3"], children: ["id4", "id9"] });
    expect(actual.getChildren("id4")).toEqual(["id5", "id7"]);
    expect(actual.getChildren("id5")).toEqual(["id6"]);
    expect(actual.getRuns("id6")).toEqual([
      { text: "bold", marks: { bold: true } },
      { text: " plain\n", marks: {} },
    ]);
    expect(validateDoc(actual.toJSON())).toEqual([]);
  });

  it("binds sparse merged rows to their actual columns and keeps editing guards", () => {
    const doc = newDoc();
    const table = doc.insertTable({
      rows: [
        [[{ text: "anchor", marks: {} }], [], [{ text: "right", marks: {} }]],
        [[], [], [{ text: "bottom", marks: {} }]],
      ],
      merges: [{ row: 0, col: 0, rowspan: 2, colspan: 2 }],
    });
    const [top, bottom] = doc.getChildren(table);
    const [anchor, right] = doc.getChildren(top!);
    const [last] = doc.getChildren(bottom!);
    const jsonTable = doc.toJSON().blocks[table] as { columnOrder: string[] };
    expect(doc.getChildren(bottom!)).toHaveLength(1);
    expect(doc.getBlock(anchor!)).toMatchObject({
      attrs: { rowspan: 2, colspan: 2, columnId: jsonTable.columnOrder[0] },
    });
    expect(doc.getBlock(right!)).toMatchObject({ attrs: { columnId: jsonTable.columnOrder[2] } });
    expect(doc.getBlock(last!)).toMatchObject({ attrs: { columnId: jsonTable.columnOrder[2] } });
    expect(() => doc.insertBlock("table-cell", undefined, { parent: top })).toThrow();
    doc.setTableColumnColor(table, 2, "#abcdef");
    expect(doc.getBlock(last!)).toMatchObject({ attrs: { columnColor: "#abcdef" } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });

  it("inserts at the requested position with an explicit or generated id", () => {
    const doc = newDoc();
    const first = doc.insertBlock("paragraph", undefined, { id: "first" });
    doc.insertBlock("paragraph", undefined, { id: "last" });
    expect(doc.insertTable({ rows: [[[]]] }, { id: "table", after: first })).toBe("table");
    const generated = doc.insertTable({ rows: [[[]]] });
    expect(generated).not.toBe("table");
    expect(doc.getChildren("doc")).toEqual(["first", "table", "last", generated]);
  });

  it("sends one update, undoes and redoes in one step, and converges on a peer", () => {
    const doc = newDoc();
    const peer = loadDoc(doc.encode());
    const before = doc.toJSON();
    const updates: Uint8Array[] = [];
    doc.raw.on("update", (update: Uint8Array) => updates.push(update));
    doc.insertTable(input);
    const inserted = doc.toJSON();
    expect(updates).toHaveLength(1);
    peer.applyUpdate(updates[0]!);
    expect(peer.toJSON()).toEqual(inserted);
    doc.undo();
    expect(doc.toJSON()).toEqual(before);
    expect(doc.canUndo).toBe(false);
    peer.applyUpdate(updates[1]!);
    expect(peer.toJSON()).toEqual(before);
    doc.redo();
    expect(doc.toJSON()).toEqual(inserted);
    peer.applyUpdate(updates[2]!);
    expect(peer.toJSON()).toEqual(inserted);
  });
});
