import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, loadDoc } from "../src/core";
import { attach } from "../src/sync";
import { FakeProvider } from "./sync-attach.helpers";

describe("database row snapshots", () => {
  it.each([0, 1])("does not write or add undo history for an equivalent move to %i", (target) => {
    const doc = createDoc({ id: "doc" });
    const db = doc.insertBlock("database", { columns: [{ id: "name", name: "Name", type: "text" }] });
    const row = doc.insertRow(db);
    doc.insertRow(db);
    doc.setCell(db, row, "name", "edit");
    const provider = new FakeProvider();
    const session = attach(doc, provider);
    const sent = provider.sent.length;
    const before = doc.toJSON();
    doc.moveRow(db, row, target);
    expect(doc.toJSON()).toEqual(before);
    expect(provider.sent).toHaveLength(sent);
    doc.undo();
    expect(doc.getBlock(db)).toMatchObject({ rows: { [row]: {} } });
    session.detach();
  });

  it("exports concurrent sibling rows identically without changing row order", () => {
    const seed = createDoc({ id: "doc" });
    const db = seed.insertBlock("database", { columns: [{ id: "name", name: "Name", type: "text" }] });
    const a = loadDoc(seed.encode());
    const b = loadDoc(seed.encode());
    const rowA = a.insertRow(db);
    const rowB = b.insertRow(db);
    a.setCell(db, rowA, "name", "A");
    b.setCell(db, rowB, "name", "B");
    const updateA = a.encode();
    const updateB = b.encode();
    a.applyUpdate(updateB);
    b.applyUpdate(updateA);
    expect(a.getBlock(db)).toMatchObject({ rows: { [rowA]: { name: "A" }, [rowB]: { name: "B" } } });
    expect(a.getBlock(db)).toEqual(b.getBlock(db));
    const blockA = a.getBlock(db);
    const blockB = b.getBlock(db);
    expect(blockA?.type === "database" && blockA.rowOrder).toEqual(blockB?.type === "database" && blockB.rowOrder);
    expect(JSON.stringify(a.toJSON())).toBe(JSON.stringify(b.toJSON()));
  });

  it("sorts nested map and plain object keys while retaining arrays and reserved data keys", () => {
    const doc = createDoc({ id: "doc" });
    const db = doc.insertBlock("database", { columns: [{ id: "name", name: "Name", type: "text" }] });
    const blocks = doc.raw.getMap<Y.Map<unknown>>("blocks");
    const block = blocks.get(db)!;
    const nested = new Y.Map<unknown>();
    nested.set("z", JSON.parse('{"z":1,"__proto__":{"z":2,"a":3},"a":[{"z":4,"a":5},2,1]}'));
    nested.set("a", 0);
    block.set("future", nested);
    const snapshot = doc.toJSON().blocks[db]!;
    expect(JSON.stringify(snapshot)).toContain(
      '"future":{"a":0,"z":{"__proto__":{"a":3,"z":2},"a":[{"a":5,"z":4},2,1],"z":1}}'
    );
    const future = (snapshot as unknown as { future: Record<string, unknown> }).future;
    expect(Object.hasOwn(future.z as object, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(future.z)).toBe(Object.prototype);
  });
});
