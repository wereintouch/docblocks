import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidSnapshotError, createDoc, fromJSON, loadDoc, openDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

function rawMap(doc: Doc, id: string): Y.Map<unknown> {
  const block = doc.raw.getMap("blocks").get(id);
  if (!(block instanceof Y.Map)) throw new Error(`Missing raw block ${id}`);
  return block;
}

function race(columns = 2, concurrentlyMoveRemovedColumn = false) {
  const seed = createDoc({ id: "column-removal-race" });
  const table = seed.insertTable({ rows: [Array.from({ length: columns }, () => [])] });
  const base = seed.encode();
  const vector = Y.encodeStateVector(seed.raw);
  const a = loadDoc(base);
  const b = loadDoc(base);
  const row = a.insertTableRow(table);
  const [removed, survivor] = a.getChildren(row);
  const removedText = a.insertBlock("paragraph", undefined, { parent: removed! });
  const nestedText = a.insertBlock("paragraph", { indent: 1 }, { parent: removed! });
  a.insertText(nestedText, 0, "indented content");
  a.insertText(removedText, 0, "removed content");
  const survivorText = survivor === undefined ? undefined : a.insertBlock("paragraph", undefined, { parent: survivor });
  if (survivorText !== undefined) a.insertText(survivorText, 0, "surviving content");
  if (concurrentlyMoveRemovedColumn) a.moveTableColumn(table, 0, columns);
  b.removeTableColumn(table, 0);
  const add = a.encodeUpdate(vector);
  const remove = b.encodeUpdate(vector);
  return {
    a,
    b,
    base,
    table,
    row,
    removed: removed!,
    survivor: survivor!,
    removedText,
    survivorText,
    nestedText,
    add,
    remove,
  };
}

function exchange({ a, b, add, remove }: ReturnType<typeof race>): void {
  a.applyUpdate(remove);
  b.applyUpdate(add);
}

function observersInBothOrders({ a, base, add, remove }: ReturnType<typeof race>): Doc[] {
  return [
    [add, remove],
    [remove, add],
  ].map((deltas) => {
    const peer = openDoc({ id: a.meta.id });
    peer.applyUpdate(base);
    for (const delta of deltas) peer.applyUpdate(delta);
    return peer;
  });
}

function expectHidden(doc: Doc, ids: string[]): void {
  for (const id of ids) {
    expect(doc.getBlock(id)).toBeNull();
    expect(doc.getChildren(id)).toEqual([]);
    expect(doc.getRuns(id)).toEqual([]);
    expect(doc.getText(id)).toBe("");
    expect(doc.getTextLength(id)).toBe(0);
    expect(doc.toJSON().blocks).not.toHaveProperty(id);
    expect(rawMap(doc, id)).toBeInstanceOf(Y.Map);
  }
}

describe("projected cells after a concurrent column removal", () => {
  it("converges in either delivery order and preserves raw residue across binary reload without writes", () => {
    const r = race();
    const hiddenIds = [r.removed, r.removedText, r.nestedText];
    const updatesA = updateOrigins(r.a);
    const updatesB = updateOrigins(r.b);
    exchange(r);
    expect(updatesA).toEqual([null]);
    expect(updatesB).toEqual([null]);
    for (const doc of [r.a, r.b, ...observersInBothOrders(r)]) {
      const before = doc.encode();
      const restored = loadDoc(before);
      expect(Y.encodeStateVector(restored.raw)).toEqual(Y.encodeStateVector(doc.raw));
      for (const peer of [doc, restored]) {
        expect(peer.getChildren(r.row)).toEqual([r.survivor]);
        expect(peer.getText(r.survivorText!)).toBe("surviving content");
        expectHidden(peer, hiddenIds);
        expect(validateDoc(peer.toJSON())).toEqual([]);
        expect(peer.toJSON()).toEqual(r.a.toJSON());
      }
      expect(doc.encode()).toEqual(before);
    }
    expect(updatesA).toEqual([null]);
    expect(updatesB).toEqual([null]);
  });

  it("does not resurrect a removed column when a concurrent move reinserts its order entry", () => {
    const r = race(2, true);
    const removedColumn = (rawMap(r.a, r.removed).get("attrs") as Y.Map<unknown>).get("columnId");
    const survivingColumn = (rawMap(r.a, r.survivor).get("attrs") as Y.Map<unknown>).get("columnId");
    exchange(r);
    for (const doc of [r.a, r.b, loadDoc(r.a.encode()), loadDoc(r.b.encode())]) {
      const rawOrder = rawMap(doc, r.table).get("columnOrder") as Y.Array<unknown>;
      expect(rawOrder.toArray()).toContain(removedColumn);
      expect(doc.getBlock(r.table)).toMatchObject({ columnOrder: [survivingColumn] });
      expect(doc.getChildren(r.row)).toEqual([r.survivor]);
      expectHidden(doc, [r.removed, r.removedText]);
      expect(validateDoc(doc.toJSON())).toEqual([]);
    }
  });

  it("does not hide or delete another owner's child referenced by an excluded cell", () => {
    const r = race();
    exchange(r);
    const staleOrder = rawMap(r.a, r.removed).get("children") as Y.Array<string>;
    const outside = r.a.insertBlock("paragraph");
    r.a.insertText(outside, 0, "outside the row");
    staleOrder.push([outside]);
    expect(r.a.getChildren(r.a.meta.id)).toContain(outside);
    expect(r.a.getText(outside)).toBe("outside the row");
    expect(validateDoc(r.a.toJSON())).toEqual([]);
    r.a.removeTableRow(r.table, r.row);
    expect(r.a.getText(outside)).toBe("outside the row");
    expect(validateDoc(r.a.toJSON())).toEqual([]);
  });

  it("invalidates projected row and descendant reads on remove, undo and redo, not on unrelated typing", () => {
    const r = race();
    const changes: string[][] = [];
    const texts: string[] = [];
    const rowChildren: (string[] | undefined)[] = [];
    r.a.onChange(({ blockIds }) => changes.push(blockIds));
    r.a.onBlock(r.row, (block) => rowChildren.push(block.type === "table-row" ? block.children : undefined));
    r.a.observeText(r.removedText, (text) => texts.push(text));
    exchange(r);
    expect(texts).toEqual([""]);
    expect(rowChildren).toEqual([[r.survivor]]);
    const affected = [r.row, r.removed, r.removedText, r.nestedText];
    expect(changes[0]).toEqual(expect.arrayContaining(affected));
    const afterRemove = Y.encodeStateVector(r.a.raw);
    r.b.undo();
    r.a.applyUpdate(r.b.encodeUpdate(afterRemove));
    expect(texts).toEqual(["", "removed content"]);
    expect(rowChildren.at(-1)).toEqual([r.removed, r.survivor]);
    expect(changes[1]).toEqual(expect.arrayContaining(affected));
    expect(validateDoc(r.a.toJSON())).toEqual([]);
    const afterUndo = Y.encodeStateVector(r.a.raw);
    r.b.redo();
    r.a.applyUpdate(r.b.encodeUpdate(afterUndo));
    expect(texts).toEqual(["", "removed content", ""]);
    expect(rowChildren.at(-1)).toEqual([r.survivor]);
    expect(changes[2]).toEqual(expect.arrayContaining(affected));
    r.a.insertText(r.survivorText!, 0, "edit: ");
    expect(changes[3]).toEqual([r.survivorText]);
  });

  it("projects copies and row color/clear commands but removes all owned residue with the row", () => {
    const r = race();
    exchange(r);
    const a = loadDoc(r.a.encode());
    a.insertText(r.survivorText!, 0, "edit: ");
    a.setTableRowColor(r.table, r.row, "#202020");
    expect(a.getBlock(r.survivor)).toMatchObject({ attrs: { rowColor: "#202020" } });
    expect((rawMap(a, r.removed).get("attrs") as Y.Map<unknown>).has("rowColor")).toBe(false);
    a.insertTableColumn(r.table);
    a.moveTableColumn(r.table, 0, 2);
    expect(a.getChildren(r.row)).toHaveLength(2);
    expect(a.getChildren(r.row)[1]).toBe(r.survivor);
    expect(a.getBlock(r.removed)).toBeNull();
    const copy = a.duplicateTableRow(r.table, r.row);
    const copyCells = a.getChildren(copy);
    expect(copyCells).toHaveLength(2);
    expect(a.getText(a.getChildren(copyCells[1]!)[0]!)).toBe("edit: surviving content");
    a.clearTableRow(r.table, r.row);
    expect(a.getChildren(r.survivor)).toEqual([]);
    expectHidden(a, [r.removed, r.removedText, r.nestedText]);
    r.b.applyUpdate(a.encodeUpdate(Y.encodeStateVector(r.b.raw)));
    expect(r.b.toJSON()).toEqual(a.toJSON());
    expect(validateDoc(r.b.toJSON())).toEqual([]);
    a.removeTableRow(r.table, r.row);
    for (const id of [r.row, r.removed, r.removedText, r.nestedText]) {
      expect(a.raw.getMap("blocks").has(id)).toBe(false);
    }
    expect(loadDoc(a.encode()).toJSON()).toEqual(a.toJSON());
  });

  it("does not hide an unknown column binding, including a column deleted from another table", () => {
    const r = race();
    exchange(r);
    const doc = loadDoc(r.a.encode());
    const survivorAttrs = rawMap(doc, r.survivor).get("attrs") as Y.Map<unknown>;
    const survivorColumn = survivorAttrs.get("columnId");
    survivorAttrs.set("columnId", "never-a-column");
    expect(doc.getChildren(r.row)).toEqual([r.survivor]);
    expect(() => fromJSON(doc.toJSON())).toThrow(InvalidSnapshotError);
    expect(() => loadDoc(doc.encode())).toThrow(InvalidSnapshotError);
    survivorAttrs.set("columnId", survivorColumn);
    const otherTable = doc.insertTable({ rows: [[[]]] });
    const otherRow = doc.getChildren(otherTable)[0]!;
    const otherCell = doc.getChildren(otherRow)[0]!;
    const attrs = rawMap(doc, otherCell).get("attrs") as Y.Map<unknown>;
    const deleted = (rawMap(doc, r.removed).get("attrs") as Y.Map<unknown>).get("columnId");
    for (const unknown of ["never-a-column", deleted]) {
      attrs.set("columnId", unknown);
      const json = doc.toJSON();
      expect(doc.getChildren(otherRow)).toEqual([otherCell]);
      expect(validateDoc(json)).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: `blocks.${otherCell}.attrs.columnId` })])
      );
      expect(() => fromJSON(json)).toThrow(InvalidSnapshotError);
      expect(() => loadDoc(doc.encode())).toThrow(InvalidSnapshotError);
    }
  });

  it("does not inherit deletion provenance from a previous table with the same block ID", () => {
    const r = race();
    exchange(r);
    const doc = loadDoc(r.a.encode());
    const oldColumn = (rawMap(doc, r.removed).get("attrs") as Y.Map<unknown>).get("columnId");
    doc.removeBlock(r.table);
    doc.undo();
    expectHidden(doc, [r.removed, r.removedText]);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    doc.redo();
    const table = doc.insertBlock("table", { cols: 1 }, { id: r.table });
    const row = doc.insertTableRow(table);
    const cell = doc.getChildren(row)[0]!;
    (rawMap(doc, cell).get("attrs") as Y.Map<unknown>).set("columnId", oldColumn);
    expect(doc.getChildren(row)).toEqual([cell]);
    expect(() => loadDoc(doc.encode())).toThrow(InvalidSnapshotError);
  });

  it("keeps the paragraph conversion loadable when the last column removal races a populated row", () => {
    const r = race(1);
    const textChanges: string[] = [];
    r.a.observeText(r.removedText, (text) => textChanges.push(text));
    exchange(r);
    for (const merged of [r.a, r.b, ...observersInBothOrders(r)]) {
      for (const doc of [merged, loadDoc(merged.encode())]) {
        expect(doc.getBlock(r.table)).toEqual({ type: "paragraph" });
        expectHidden(doc, [r.row, r.removed, r.removedText, r.nestedText]);
        expect(validateDoc(doc.toJSON())).toEqual([]);
      }
    }
    const restored = loadDoc(r.a.encode());
    r.b.undo();
    const undo = r.b.encode();
    for (const doc of [r.a, restored]) {
      doc.applyUpdate(undo);
      expect(doc.getChildren(r.table)).toContain(r.row);
      expect(doc.getChildren(r.row)).toEqual([r.removed]);
      expect(doc.getText(r.removedText)).toBe("removed content");
      expect(validateDoc(doc.toJSON())).toEqual([]);
    }
    r.b.redo();
    r.a.applyUpdate(r.b.encode());
    expect(r.a.getBlock(r.table)).toEqual({ type: "paragraph" });
    expectHidden(r.a, [r.row, r.removed, r.removedText, r.nestedText]);
    expect(textChanges).toEqual(["", "removed content", ""]);
  });
});

function updateOrigins(doc: Doc): unknown[] {
  const origins: unknown[] = [];
  doc.raw.on("update", (_update: Uint8Array, origin: unknown) => origins.push(origin));
  return origins;
}
