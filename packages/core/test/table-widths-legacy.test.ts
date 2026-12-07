import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { changeBlockType } from "../src/core/commands";
import { validateDoc } from "../src/schema";
import type { DocJSON } from "../src/schema";

/**
 *acceptance: the canonical nested `attrs.columnWidths` map is the width
 * storage; saved bytes that predate it (the map removed — real old bytes)
 * stand the shared top-level aux mirror, so concurrent first widths of two
 * legacy forks survive the exchange, the competing map creations resolve
 * deterministically per column, and the undo of a legacy fork keeps the
 * survivor. removeBlockAttr clears BOTH storages in one step (undo restores
 * both); a fresh table's eagerly allocated empty map never materializes
 * attrs in the JSON; an additive block field with a width-like prefix
 * survives the save on any block (no reserved key namespace).
 */
describe("the table width storage: canonical map + legacy aux mirror", () => {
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

  /**
   * Real legacy bytes: the preallocated widths map is removed from the
   * saved layout (the attrs record goes with it when it stands nothing
   * else — the pre-map writer's shape).
   */
  const legacyBytes = (doc: Doc, tableId: string): Uint8Array => {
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

  /** A two-column widthless table with one full row. */
  const seedTable = (id: string): { a: Doc; table: string } => {
    const a = createDoc({ id });
    const table = a.insertBlock("table", { cols: 2 });
    a.insertTableRow(table);
    return { a, table };
  };

  /** The aux map's standing size (getMap converts a decoded placeholder). */
  const auxSize = (doc: Doc): number => doc.raw.getMap("tableWidths").size;

  it("real legacy bytes (the preallocated map removed): two peers' first widths merge", () => {
    const { a: base, table } = seedTable("tbl-real-legacy");
    const bytes = legacyBytes(base, table);
    // The bytes truly stand no width map (the legacy shape).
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

  it("legacy forks' competing map creations resolve per column, deterministically on every replica", () => {
    const { a: base, table } = seedTable("tbl-competing-maps");
    const bytes = legacyBytes(base, table);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    // Each fork creates its OWN nested map (the concurrent-creation race
    // the aux mirror covers): one map struct wins, the loser's entries
    // survive through the aux entries.
    a.setTableColumnWidth(table, 0, 130);
    b.setTableColumnWidth(table, 1, 240);
    exchange(a, b);
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 240]);
    expect(jsonWidths(b.toJSON(), table)).toEqual([130, 240]);
    expect(a.toJSON()).toEqual(b.toJSON());
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("two legacy forks competing on ONE column converge to the same standing width on every replica", () => {
    const { a: base, table } = seedTable("tbl-competing-column");
    const bytes = legacyBytes(base, table);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.setTableColumnWidth(table, 0, 130);
    b.setTableColumnWidth(table, 0, 240);
    exchange(a, b);
    const widths = jsonWidths(a.toJSON(), table);
    // The canonical map is authoritative where it stands an entry: the
    // winning fork's map value stands (either side's), identically on both
    // replicas (the derivation never diverges per peer).
    expect(widths).toBeDefined();
    expect([130, 240]).toContain(widths![0]);
    expect(jsonWidths(b.toJSON(), table)).toEqual(widths);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("the undo of a legacy fork's width set keeps the other fork's width (aux fallback)", () => {
    const { a: base, table } = seedTable("tbl-legacy-fork-undo");
    const bytes = legacyBytes(base, table);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.setTableColumnWidth(table, 0, 130);
    b.setTableColumnWidth(table, 1, 240);
    exchange(a, b);
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 240]);
    a.undo();
    // A's set is gone on BOTH storages (one transaction, one undo step);
    // B's width stands (its map entry or its aux mirror — whichever the
    // merge kept), the cleared column returns to the default.
    expect(jsonWidths(a.toJSON(), table)).toEqual([100, 240]);
    // The undo rides the exchange: B stands the same resolution.
    b.applyUpdate(a.encode());
    expect(jsonWidths(b.toJSON(), table)).toEqual([100, 240]);
    expect(jsonWidths(loadDoc(a.encode()).toJSON(), table)).toEqual([100, 240]);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("sequential legacy width sets stand (an old writer's later update wins)", () => {
    const { a: base, table } = seedTable("tbl-legacy-sequential");
    const bytes = legacyBytes(base, table);
    const a = loadDoc(bytes);
    a.setTableColumnWidth(table, 0, 130);
    a.setTableColumnWidth(table, 0, 260);
    expect(jsonWidths(a.toJSON(), table)).toEqual([260, 100]);
    a.undo();
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 100]);
    a.undo();
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("removeBlockAttr(columnWidths) clears the width entries; undo restores them", () => {
    const { a, table } = seedTable("tbl-clear-undo");
    a.setTableColumnWidth(table, 0, 150);
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 100]);
    // The eager table writes the canonical map alone (no aux overhead)...
    expect(auxSize(a)).toBe(0);
    a.removeBlockAttr(table, "columnWidths");
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    // ...and the clear keeps the canonical container (an empty map stands).
    const yblock = a.raw.getMap("blocks").get(table);
    const attrs = yblock instanceof Y.Map ? yblock.get("attrs") : null;
    expect(attrs instanceof Y.Map && (attrs as Y.Map<unknown>).get("columnWidths") instanceof Y.Map).toBe(true);
    expect(auxSize(a)).toBe(0);
    expect(validateDoc(a.toJSON())).toEqual([]);
    a.undo();
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 100]);
    a.redo();
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
  });

  it("removeBlockAttr clears the aux entries of a table whose canonical map was lost", () => {
    const { a: base, table } = seedTable("tbl-aux-only-clear");
    const bytes = legacyBytes(base, table);
    const a = loadDoc(bytes);
    a.setTableColumnWidth(table, 0, 130);
    // The legacy path stands the aux entry (the eager map never existed).
    expect(auxSize(a)).toBe(2); // the marker + the width entry
    // Simulate the lost concurrent map creation: the canonical map is gone,
    // the aux entry is the only standing width.
    const yblock = a.raw.getMap("blocks").get(table);
    const attrs = yblock instanceof Y.Map ? yblock.get("attrs") : null;
    if (attrs instanceof Y.Map) attrs.delete("columnWidths");
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 100]);
    a.removeBlockAttr(table, "columnWidths");
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    expect(auxSize(a)).toBe(1); // the marker stands; the width entry is cleared
    a.undo();
    expect(jsonWidths(a.toJSON(), table)).toEqual([130, 100]);
  });

  it("a fresh table's eagerly allocated empty map never materializes attrs in the JSON", () => {
    const a = createDoc({ id: "tbl-eager-map" });
    const table = a.insertBlock("table", { cols: 2 });
    const json = a.toJSON();
    // The eager map stands in the raw layout...
    const yblock = a.raw.getMap("blocks").get(table);
    const attrs = yblock instanceof Y.Map ? yblock.get("attrs") : null;
    expect(attrs instanceof Y.Map).toBe(true);
    expect(attrs instanceof Y.Map && (attrs as Y.Map<unknown>).get("columnWidths") instanceof Y.Map).toBe(true);
    // ...and stands no attr (nor an empty attrs record) in the JSON.
    expect((json.blocks[table] as { attrs?: unknown }).attrs).toBeUndefined();
    expect(jsonWidths(json, table)).toBeUndefined();
    expect(validateDoc(json)).toEqual([]);
    // The reload keeps the widthless stand (the derivation, not the map).
    const reloaded = loadDoc(a.encode());
    expect(jsonWidths(reloaded.toJSON(), table)).toBeUndefined();
    // The first width set materializes the attr (the full array stands).
    a.setTableColumnWidth(table, 0, 150);
    expect(jsonWidths(a.toJSON(), table)).toEqual([150, 100]);
  });

  it("an additive field with a width-like prefix survives on any block (no reserved key namespace)", () => {
    const raw = {
      v: 1,
      id: "d",
      title: "t",
      createdAt: "2026-01-01T00:00:00Z",
      blocks: {
        d: { type: "root", children: ["p", "tbl"] },
        p: { type: "paragraph", content: [], "columnWidths:next": "kept" },
        tbl: { type: "table", columnOrder: ["c1"], "columnWidths:next": 7 },
      },
    } as unknown as DocJSON;
    const a = fromJSON(raw);
    expect((a.getBlock("p") as unknown as Record<string, unknown>)["columnWidths:next"]).toBe("kept");
    expect((a.getBlock("tbl") as unknown as Record<string, unknown>)["columnWidths:next"]).toBe(7);
    // The save round-trips the field (the export contract keeps additive data).
    const round = fromJSON(a.toJSON());
    expect((round.getBlock("p") as unknown as Record<string, unknown>)["columnWidths:next"]).toBe("kept");
    expect((round.getBlock("tbl") as unknown as Record<string, unknown>)["columnWidths:next"]).toBe(7);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("changeBlockType to a table preallocates the (empty) widths map", () => {
    const doc = createDoc({ id: "tbl-cta" });
    const p = doc.insertBlock("divider");
    changeBlockType(doc.raw, () => "col1", p, "table", undefined);
    const yblock = doc.raw.getMap("blocks").get(p);
    const attrs = yblock instanceof Y.Map ? yblock.get("attrs") : null;
    expect(attrs instanceof Y.Map && (attrs as Y.Map<unknown>).get("columnWidths") instanceof Y.Map).toBe(true);
    expect(doc.toJSON().blocks[p]?.type).toBe("table");
    expect((doc.toJSON().blocks[p] as { attrs?: unknown }).attrs).toBeUndefined();
    expect(validateDoc(doc.toJSON())).toEqual([]);
    // A width patch stands identity-keyed in the eager map.
    changeBlockType(doc.raw, () => "col2", p, "divider", undefined);
    changeBlockType(doc.raw, () => "col9", p, "table", { columnWidths: [140] });
    expect(jsonWidths(doc.toJSON(), p)).toEqual([140]);
  });
});
