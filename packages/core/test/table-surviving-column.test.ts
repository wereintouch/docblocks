import { expect, it, vi } from "vitest";
import * as Y from "yjs";

import { InvalidAttrsError, createDoc, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";

it("rejects a foreign column on a short row before opening a transaction", () => {
  const doc = createDoc({ id: "short" });
  const table = doc.insertBlock("table", { cols: 2 });
  const row = doc.insertBlock("table-row", undefined, { parent: table });
  const cell = doc.insertBlock("table-cell", undefined, { parent: row });
  const fresh = loadDoc(doc.encode());
  const before = fresh.toJSON();
  const update = vi.fn();
  fresh.raw.on("update", update);
  expect(() => fresh.updateBlock(cell, { columnId: "unknown" })).toThrow(InvalidAttrsError);
  expect(update).not.toHaveBeenCalled();
  expect(fresh.canUndo).toBe(false);
  expect(fresh.toJSON()).toEqual(before);
  expect(loadDoc(fresh.encode()).toJSON()).toEqual(before);
});

it("keeps text typed during conversion as an editable sibling if a column survives", () => {
  const a = createDoc({ id: "split" });
  const table = a.insertTable({ rows: [[[]]] });
  const b = loadDoc(a.encode());
  b.removeTableColumn(table, 0);
  const typed = vi.fn();
  b.onBlock(table, () => typed(b.getText(table)));
  b.insertText(table, 0, "draft", { bold: true });
  expect(typed).toHaveBeenCalledWith("draft");
  const runs = b.getRuns(table);
  expect(b.getChildren("split")).toEqual([table]);
  expect(b.getText(table)).toBe("draft");
  expect(loadDoc(b.encode()).toJSON()).toEqual(b.toJSON());
  a.insertTableColumn(table);
  const add = a.encode();
  a.applyUpdate(b.encode());
  const changed = new Set<string>();
  b.onChange(({ blockIds }) => blockIds.forEach((id) => changed.add(id)));
  b.applyUpdate(add);
  expect(a.toJSON()).toEqual(b.toJSON());
  const [original, sibling] = b.getChildren("split");
  expect(original).toBe(table);
  expect(sibling).toBeDefined();
  expect(changed.has(sibling!)).toBe(true);
  expect(changed.has("split")).toBe(true);
  expect(b.getRuns(sibling!)).toEqual(runs);
  expect(b.getBlock(table)?.type).toBe("table");
  expect(validateDoc(b.toJSON())).toEqual([]);
  b.undo();
  expect(b.getChildren("split")).toEqual([table]);
  b.redo();
  expect(b.getRuns(sibling!)).toEqual(runs);
  const copy = loadDoc(b.encode());
  copy.deleteText(sibling!, 0, 5);
  copy.insertText(sibling!, 0, "after");
  copy.removeTableColumn(table, 0);
  expect(copy.getText(sibling!)).toBe("after");
  expect(copy.getChildren("split")).toEqual([table, sibling]);
  expect(loadDoc(copy.encode()).toJSON()).toEqual(copy.toJSON());
});

it("keeps peer text visible when the first writer undoes their typing", () => {
  const a = createDoc({ id: "authors" });
  const table = a.insertTable({ rows: [[[]]] });
  const b = loadDoc(a.encode());
  a.insertTableColumn(table);
  b.removeTableColumn(table, 0);
  b.insertText(table, 0, "B");
  a.applyUpdate(b.encode());
  const sibling = a.getChildren("authors")[1]!;
  a.insertText(sibling, 1, "A");
  b.applyUpdate(a.encode());
  b.undo();
  expect(b.getText(sibling)).toBe("A");
  b.undo();
  expect(b.getText(sibling)).toBe("A");
  expect(b.getChildren("authors")).toEqual([table, sibling]);
  expect(validateDoc(b.toJSON())).toEqual([]);
  a.applyUpdate(b.encode());
  expect(a.toJSON()).toEqual(b.toJSON());
  b.redo();
  expect(b.getText(sibling)).toBe("A");
  expect(b.getChildren("authors")).toEqual([table, sibling]);
  expect(loadDoc(b.encode()).toJSON()).toEqual(b.toJSON());
});

it("distinguishes an edited indent from an inherited indent on an empty paragraph", () => {
  const a = createDoc({ id: "indented" });
  a.insertBlock("paragraph");
  const table = a.insertTable({ rows: [[[]]] });
  const b = loadDoc(a.encode());
  a.insertTableColumn(table);
  b.removeTableColumn(table, 0);
  b.updateBlock(table, { indent: 1 });
  b.applyUpdate(a.encode());
  const sibling = b.getChildren("indented")[2];
  expect(sibling).toBeDefined();
  expect(b.getBlock(sibling!)).toEqual({ type: "paragraph", attrs: { indent: 1 } });
  expect(validateDoc(b.toJSON())).toEqual([]);
});

it("retains an empty paragraph with explicit formatting after a split", () => {
  const a = createDoc({ id: "formatted" });
  const table = a.insertTable({ rows: [[[]]] });
  const b = loadDoc(a.encode());
  a.insertTableColumn(table);
  b.removeTableColumn(table, 0);
  b.updateBlock(table, { align: "center" });
  b.applyUpdate(a.encode());
  const sibling = b.getChildren("formatted")[1];
  expect(sibling).toBeDefined();
  expect(b.getBlock(sibling!)).toEqual({ type: "paragraph", attrs: { align: "center" } });
});

it("keeps the edited type, position and alignment of a converted paragraph", () => {
  const a = createDoc({ id: "styled" });
  const table = a.insertTable({ rows: [[[]]] });
  const next = a.insertBlock("paragraph");
  const b = loadDoc(a.encode());
  a.insertTableColumn(table);
  a.setTableColumnWidth(table, 1, 150);
  b.removeTableColumn(table, 0);
  b.insertText(table, 0, "Title");
  b.changeBlockType(table, "heading", { level: 2 });
  b.updateBlock(table, { align: "center" });
  b.moveBlock(table, "styled", 2);
  const heading = b.getBlock(table);
  expect(heading).toMatchObject({ type: "heading", attrs: { level: 2, align: "center" } });
  expect(loadDoc(b.encode()).toJSON()).toEqual(b.toJSON());
  a.applyUpdate(b.encode());
  b.applyUpdate(a.encode());
  const [first, second, sibling] = b.getChildren("styled");
  expect([first, second]).toEqual([next, table]);
  expect(b.getBlock(sibling!)).toEqual(heading);
  expect(b.getBlock(table)).toMatchObject({ type: "table", attrs: { columnWidths: [150] } });
  expect(loadDoc(a.encode()).toJSON()).toEqual(b.toJSON());
});

it("uses visible indices around a converted table and removes the paragraph with its text", () => {
  const doc = createDoc({ id: "order" });
  const table = doc.insertTable({ rows: [[[]]] });
  const next = doc.insertBlock("paragraph");
  const last = doc.insertBlock("paragraph");
  doc.removeTableColumn(table, 0);
  doc.insertText(table, 0, "discard");
  doc.moveBlock(last, "order", 2);
  expect(doc.getChildren("order")).toEqual([table, next, last]);
  doc.removeBlock(table);
  expect(doc.getChildren("order")).toEqual([next, last]);
  expect(loadDoc(doc.encode()).toJSON()).toEqual(doc.toJSON());
});

it("keeps a concurrently inserted column in both original and newly inserted rows", () => {
  const seed = createDoc({ id: "survivor" });
  const table = seed.insertTable({ rows: [[[]]] });
  const first = seed.getChildren(table)[0]!;
  const base = seed.encode();
  const vector = Y.encodeStateVector(seed.raw);
  const a = loadDoc(base);
  const b = loadDoc(base);
  a.insertTableColumn(table);
  a.setTableColumnWidth(table, 1, 237);
  const last = a.insertTableRow(table);
  const content = [first, last].map((row, i) => {
    const [removed, cell] = a.getChildren(row);
    const text = a.insertBlock("paragraph", undefined, { parent: cell! });
    a.insertText(text, 0, `keep ${i}`);
    return { row, cell: cell!, removed: removed!, text };
  });
  const block = a.getBlock(table);
  if (block?.type !== "table") throw new Error("Missing table");
  const [, column] = block.columnOrder;
  b.removeTableColumn(table, 0);
  expect(b.getBlock(table)).toEqual({ type: "paragraph" });
  expect(b.getBlock(first)).toBeNull();
  expect(loadDoc(b.encode()).toJSON()).toEqual(b.toJSON());
  const add = a.encodeUpdate(vector);
  const remove = b.encodeUpdate(vector);
  a.applyUpdate(remove);
  b.applyUpdate(add);
  const peers = [
    [add, remove],
    [remove, add],
  ].map((updates) => {
    const peer = loadDoc(base);
    for (const update of updates) peer.applyUpdate(update);
    return peer;
  });
  for (const peer of [a, b, ...peers]) {
    expect(peer.getBlock(table)).toMatchObject({ type: "table", columnOrder: [column], children: [first, last] });
    expect(peer.getBlock(table)).toMatchObject({ attrs: { columnWidths: [237] } });
    for (const [i, { row, cell, text, removed }] of content.entries()) {
      expect(peer.getChildren(row)).toEqual([cell]);
      expect(peer.getBlock(removed)).toBeNull();
      expect(peer.getBlock(cell)).toMatchObject({ attrs: { columnId: column }, children: [text] });
      expect(peer.getText(text)).toBe(`keep ${i}`);
    }
    expect(validateDoc(peer.toJSON())).toEqual([]);
    const copy = loadDoc(peer.encode());
    expect(copy.toJSON()).toEqual(a.toJSON());
    copy.insertTableRow(table);
    expect(validateDoc(copy.toJSON())).toEqual([]);
  }
  const merged = b.toJSON();
  b.undo();
  a.applyUpdate(b.encode());
  expect(a.toJSON()).toEqual(b.toJSON());
  expect(b.getBlock(table)).toMatchObject({ columnOrder: block.columnOrder });
  for (const { row, removed, cell } of content) expect(b.getChildren(row)).toEqual([removed, cell]);
  expect(validateDoc(b.toJSON())).toEqual([]);
  b.redo();
  expect(b.toJSON().blocks).toEqual(merged.blocks);
  expect(loadDoc(b.encode()).toJSON()).toEqual(b.toJSON());
});
