import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DocJSON } from "../src/schema";

/**
 * acceptance: the first optional `attrs` field of a known type that has no
 * attrs schema (the cross-minor additive — a future minor's data on a known
 * type) survives the save. The lenient reader boundary (fromJSON / loadDoc)
 * preserves the record as-is (no spec stands to check its values — the
 * opaque reader's parity), the read carries it into the export, the write
 * stands it back into the layout, and a re-save (encode -> load, JSON ->
 * fromJSON) keeps it. The strict validator (the writer's stand) keeps
 * rejecting it: the current author cannot write what it does not own.
 */
describe("the first optional attrs of an attrs-less known type (the cross-minor stand)", () => {
  /** A v1 doc with one table, one row, one cell; the row's id. */
  const seedTable = (id: string): { doc: Doc; rowId: string; cellId: string } => {
    const doc = createDoc({ id });
    const table = doc.insertBlock("table", {});
    const rowId = doc.insertBlock("table-row", undefined, { parent: table });
    const cellId = doc.insertBlock("table-cell", undefined, { parent: rowId });
    return { doc, rowId, cellId };
  };

  const rowJson = (json: DocJSON, rowId: string): Record<string, unknown> =>
    json.blocks[rowId] as unknown as Record<string, unknown>;

  it("the strict validator rejects the record, the lenient boundary accepts it", () => {
    const { doc, rowId, cellId } = seedTable("fa-fwd-1");
    const json = doc.toJSON();
    rowJson(json, rowId).attrs = { rowNote: "row note" };
    // The strict posture (the writer's stand): the current author cannot
    // write attrs the type does not own.
    const strict = validateDoc(json);
    expect(strict.some((error) => error.path === `blocks.${rowId}.attrs`)).toBe(true);
    expect(strict.some((error) => error.message.includes("has no attributes"))).toBe(true);
    // The lenient posture (the cross-minor load): the additive record stands
    // preserved as-is (no spec stands to check it), the rest of the doc
    // keeps its checks.
    expect(validateDoc(json, true)).toEqual([]);
    // The doc stands: the cell and its binding survive the checks.
    expect(rowJson(json, rowId).children).toEqual([cellId]);
  });

  it("rejects non-object forward attrs on JSON and binary load", () => {
    for (const attrs of [null, "invalid", 7, ["invalid"]]) {
      const { doc, rowId } = seedTable("fa-fwd-invalid");
      const json = doc.toJSON();
      rowJson(json, rowId).attrs = attrs;
      expect(validateDoc(json, true).some((error) => error.path === `blocks.${rowId}.attrs`)).toBe(true);
      expect(() => fromJSON(json)).toThrow();

      const row = doc.raw.getMap("blocks").get(rowId) as Y.Map<unknown>;
      row.set("attrs", attrs);
      expect(() => loadDoc(doc.encode())).toThrow();
    }
  });

  it("the lenient JSON import keeps the value: export, a neighbor edit, and the saved JSON's reload", () => {
    const { doc, rowId, cellId } = seedTable("fa-fwd-2");
    const json = doc.toJSON();
    rowJson(json, rowId).attrs = { rowNote: "row note" };
    // The reader boundary (the lenient load) accepts the record.
    const imported = fromJSON(json);
    expect(rowJson(imported.toJSON(), rowId)).toEqual({
      type: "table-row",
      attrs: { rowNote: "row note" },
      children: [cellId],
    });
    // A neighbor edit (the standing cell's attr) keeps the value in the
    // export (the edit neither drops nor rewrites the record).
    imported.updateBlock(cellId, { align: "center" });
    expect(rowJson(imported.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
    // The saved JSON's reload keeps the value (the import stands the
    // record back into the layout — no loss on the JSON save).
    const reloaded = fromJSON(imported.toJSON());
    expect(rowJson(reloaded.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
    // The re-save's binary round trip keeps it too.
    const again = loadDoc(reloaded.encode());
    expect(rowJson(again.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
  });

  it("the future writer's binary snapshot stands the value on read, over a neighbor edit and the re-save", () => {
    const { doc, rowId, cellId } = seedTable("fa-fwd-3");
    // The future minor's bytes: the attrs-less type stands an attrs record
    // on the raw layout (the reader's spec has no schema for it).
    const rowMap = doc.raw.getMap("blocks").get(rowId) as Y.Map<unknown>;
    const future = new Y.Map<unknown>();
    future.set("rowNote", "row note");
    rowMap.set("attrs", future);
    // The lenient snapshot load accepts the bytes (the projected JSON
    // carries the record; the strict posture would reject it).
    const loaded = loadDoc(doc.encode());
    expect(rowJson(loaded.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
    // A neighbor edit on the loaded doc keeps the value (the standing edit
    // does not drop the record on export).
    loaded.updateBlock(cellId, { align: "center" });
    expect(rowJson(loaded.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
    // The re-save (the binary's reload) keeps the value — the raw layer
    // carries it and the read stands it into the export.
    const again = loadDoc(loaded.encode());
    expect(rowJson(again.toJSON(), rowId).attrs).toEqual({ rowNote: "row note" });
  });

  it("a nested value shape survives the round trip as-is (no spec to check it)", () => {
    const { doc, rowId } = seedTable("fa-fwd-4");
    const json = doc.toJSON();
    rowJson(json, rowId).attrs = { rowNote: { level: 2, tags: ["a", "b"] } };
    const imported = fromJSON(json);
    expect(rowJson(imported.toJSON(), rowId).attrs).toEqual({ rowNote: { level: 2, tags: ["a", "b"] } });
    const again = loadDoc(imported.encode());
    expect(rowJson(again.toJSON(), rowId).attrs).toEqual({ rowNote: { level: 2, tags: ["a", "b"] } });
  });

  it("an empty attrs map of the future writer stands the absence (the omitted-attrs export rule)", () => {
    const { doc, rowId } = seedTable("fa-fwd-5");
    const rowMap = doc.raw.getMap("blocks").get(rowId) as Y.Map<unknown>;
    rowMap.set("attrs", new Y.Map<unknown>());
    const loaded = loadDoc(doc.encode());
    expect("attrs" in rowJson(loaded.toJSON(), rowId)).toBe(false);
    expect(validateDoc(loaded.toJSON(), true)).toEqual([]);
  });
});
