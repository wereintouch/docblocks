import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DocJSON } from "../src/schema";

/**
 *acceptance: two peers' FIRST independent column widths merge per column
 * (no stored width is lost): the widthless stand carries no jointly
 * inherited storage, so the per-column entries must merge on exchange —
 * on a fresh table, on legacy loaded widthless bytes, and on a JSON-input
 * table with stored widths. The undo of a width set returns to the prior
 * stand (the widthless attr when no other entry stands), and the internal
 * per-column storage never reaches the JSON export (the positional
 * `columnWidths` derivation stands alone).
 */
describe("concurrent first column widths merge per column", () => {
  const exchange = (a: Doc, b: Doc): void => {
    const aBytes = a.encode();
    const bBytes = b.encode();
    a.applyUpdate(bBytes);
    b.applyUpdate(aBytes);
  };
  const jsonWidths = (json: DocJSON, tableId: string): number[] | undefined => {
    const block = json.blocks[tableId];
    if (block === undefined || block.type !== "table") return undefined;
    return (block.attrs as { columnWidths?: number[] } | undefined)?.columnWidths;
  };

  /** A two-column widthless table with one full row. */
  const seedTable = (id: string): { a: Doc; table: string } => {
    const a = createDoc({ id });
    const table = a.insertBlock("table", { cols: 2 });
    a.insertTableRow(table);
    return { a, table };
  };

  it("two peers' first widths of a fresh widthless table both survive the exchange", () => {
    const { a, table } = seedTable("tbl-first-widths");
    const b = loadDoc(a.encode());
    a.setTableColumnWidth(table, 0, 150);
    b.setTableColumnWidth(table, 1, 220);
    exchange(a, b);
    const ja = a.toJSON();
    // Both edits survive on BOTH replicas (the per-column merge), not just
    // one side's local view.
    expect(jsonWidths(ja, table)).toEqual([150, 220]);
    expect(jsonWidths(b.toJSON(), table)).toEqual([150, 220]);
    expect(validateDoc(ja)).toEqual([]);
    // The reload keeps the merged pair (the storage, not a local view).
    const reloaded = loadDoc(a.encode());
    expect(jsonWidths(reloaded.toJSON(), table)).toEqual([150, 220]);
    // Consistent per-column merge: the replicas' snapshots agree.
    expect(a.toJSON()).toEqual(b.toJSON());
  });

  /**
   * Real legacy bytes: the eagerly allocated (empty) widths map is removed
   * from the saved layout — the pre-map writer's shape (the attrs record
   * goes with it when it stands nothing else).
   */
  const stripWidthsMap = (doc: Doc, tableId: string): Uint8Array => {
    const ydoc = doc.raw;
    const table = ydoc.getMap("blocks").get(tableId);
    if (table instanceof Y.Map) {
      const attrs = table.get("attrs");
      if (attrs instanceof Y.Map) {
        attrs.delete("columnWidths");
        if (attrs.size === 0) table.delete("attrs");
      }
    }
    return Y.encodeStateAsUpdate(ydoc);
  };

  it("two peers' first widths merge on real legacy bytes (the map removed)", () => {
    // The base stands in saved bytes whose width map is removed (the legacy
    // shape): both peers load the SAME bytes and set the first widths
    // independently (the concurrent map creation the aux mirror covers).
    const base = createDoc({ id: "tbl-legacy-bytes" });
    const table = base.insertBlock("table", { cols: 2 });
    base.insertTableRow(table);
    const bytes = stripWidthsMap(base, table);
    const probe = loadDoc(bytes);
    expect(jsonWidths(probe.toJSON(), table)).toBeUndefined();
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.setTableColumnWidth(table, 0, 130);
    b.setTableColumnWidth(table, 1, 240);
    exchange(a, b);
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 240]);
    expect(jsonWidths(b.toJSON(), table)).toEqual([130, 240]);
    expect(jsonWidths(loadDoc(a.encode()).toJSON(), table)).toEqual([130, 240]);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("a JSON-input table's stored widths survive a concurrent first width set", () => {
    const raw: DocJSON = {
      v: 1,
      id: "d",
      title: "t",
      createdAt: "2026-01-01T00:00:00Z",
      blocks: {
        d: { type: "root", children: ["tbl"] },
        tbl: { type: "table", columnOrder: ["c1", "c2"], attrs: { columnWidths: [200, 100] }, children: ["r1"] },
        r1: { type: "table-row", children: ["x1", "x2"] },
        x1: { type: "table-cell", attrs: { columnId: "c1" }, content: [] },
        x2: { type: "table-cell", attrs: { columnId: "c2" }, content: [] },
      },
    };
    const a = fromJSON(raw);
    // The stored widths stand (identity-keyed storage, positional read).
    expect(jsonWidths(a.toJSON(), "tbl")).toEqual([200, 100]);
    const b = loadDoc(a.encode());
    a.setTableColumnWidth("tbl", 1, 220);
    b.setTableColumnWidth("tbl", 0, 300);
    exchange(a, b);
    expect(jsonWidths(a.toJSON(), "tbl")).toEqual([300, 220]);
    expect(jsonWidths(b.toJSON(), "tbl")).toEqual([300, 220]);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("undo of a width set returns to the prior stand; the peer's width stands", () => {
    const { a, table } = seedTable("tbl-undo-widths");
    const b = loadDoc(a.encode());
    a.setTableColumnWidth(table, 0, 150);
    b.setTableColumnWidth(table, 1, 220);
    exchange(a, b);
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 220]);
    a.undo();
    // A's edit is gone; B's stands (the per-column entry, not a whole-map undo).
    expect(jsonWidths(a.toJSON(), table)).toEqual([100, 220]);
    a.redo();
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 220]);
  });

  it("undo of the only width set returns to the widthless stand (the attr absent)", () => {
    const { a, table } = seedTable("tbl-undo-widthless");
    a.setTableColumnWidth(table, 0, 150);
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 100]);
    a.undo();
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    expect(validateDoc(a.toJSON())).toEqual([]);
    expect(jsonWidths(loadDoc(a.encode()).toJSON(), table)).toBeUndefined();
  });

  it("the internal per-column storage never reaches the JSON export", () => {
    const { a, table } = seedTable("tbl-export");
    a.setTableColumnWidth(table, 0, 150);
    a.setTableColumnWidth(table, 1, 220);
    const json = a.toJSON();
    const entry = json.blocks[table] as Record<string, unknown>;
    // No internal storage key stands as a block field (the positional
    // columnWidths attr is the only width surface), and no nested
    // columnWidths map leaks into attrs.
    for (const key of Object.keys(entry)) expect(key.startsWith("columnWidths:")).toBe(false);
    expect(jsonWidths(json, table)).toEqual([150, 220]);
    // The reload of the exported JSON stands the same widths (the derivation
    // round-trips through the positional array).
    const reloaded = fromJSON(json);
    expect(jsonWidths(reloaded.toJSON(), table)).toEqual([150, 220]);
  });
});
