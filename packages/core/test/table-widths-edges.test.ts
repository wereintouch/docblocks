import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc, undoManagerOf } from "../src/core";
import type { Change, Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DocJSON } from "../src/schema";

/**
 *acceptance: the width-storage edge stands. Aux keys are JSON id tuples —
 * ids carrying ':' cannot collide (an exact get never crosses tables). An
 * eagerly mapped table stands the canonical map alone: no aux overhead, and
 * an old writer's removal (the canonical storage only) leaves no stale
 * fallback that resurrects a width. The widthless `removeBlockAttr` is a
 * zero-update, zero-undo no-op (an empty eagerly allocated map stands
 * nothing), on fresh and legacy tables alike; the aux-only removal stands
 * even when the attrs record is gone; the clear keeps the canonical
 * container for the next write. A legacy mirror entry that arrives with the
 * winning canonical map unchanged still reports the table exactly once
 * (arrival and its undo), and the teardown releases the observer.
 */
describe("the table width storage: key collisions, no-ops, aux reactivity", () => {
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

  const widthsMapRawOf = (doc: Doc, tableId: string): Y.Map<unknown> | null => {
    const table = doc.raw.getMap("blocks").get(tableId);
    if (!(table instanceof Y.Map)) return null;
    const attrs = table.get("attrs");
    const widths = attrs instanceof Y.Map ? attrs.get("columnWidths") : null;
    return widths instanceof Y.Map ? widths : null;
  };

  /** Removes the eagerly allocated widths map (the legacy / map-lost shape). */
  const stripWidthsMap = (doc: Doc, tableId: string): void => {
    const table = doc.raw.getMap("blocks").get(tableId);
    if (!(table instanceof Y.Map)) return;
    const attrs = table.get("attrs");
    if (attrs instanceof Y.Map) {
      attrs.delete("columnWidths");
      if (attrs.size === 0) table.delete("attrs");
    }
  };

  /** Real legacy bytes of a seeded two-column table. */
  const legacyBytes = (doc: Doc, tableId: string): Uint8Array => {
    stripWidthsMap(doc, tableId);
    return Y.encodeStateAsUpdate(doc.raw);
  };

  /** The aux map's standing size (getMap converts a decoded placeholder). */
  const auxSize = (doc: Doc): number => doc.raw.getMap("tableWidths").size;

  it("ids carrying ':' do not collide in the aux key space", () => {
    // Table "tb" column "x:y" and table "tb:x" column "y" join to the same
    // naive key ("tb:x:y") — the JSON tuple keys stand them apart, so the
    // exact aux get never crosses tables.
    const raw: DocJSON = {
      v: 1,
      id: "d",
      title: "t",
      createdAt: "2026-01-01T00:00:00Z",
      blocks: {
        d: { type: "root", children: ["tb", "tb:x"] },
        tb: { type: "table", columnOrder: ["x:y"] },
        "tb:x": { type: "table", columnOrder: ["y"] },
      },
    };
    const a = fromJSON(raw);
    // The legacy stand on both tables (their eager maps removed): the width
    // writes go through the aux path...
    stripWidthsMap(a, "tb");
    stripWidthsMap(a, "tb:x");
    a.setTableColumnWidth("tb", 0, 130);
    a.setTableColumnWidth("tb:x", 0, 240);
    // ...and the mirror maps are lost (the concurrent-creation residue), so
    // the read falls back to the aux entries alone.
    stripWidthsMap(a, "tb");
    stripWidthsMap(a, "tb:x");
    expect(jsonWidths(a.toJSON(), "tb")).toEqual([130]);
    expect(jsonWidths(a.toJSON(), "tb:x")).toEqual([240]);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("an eager table stands no aux entry; an old writer's removal leaves no stale fallback", () => {
    const a = createDoc({ id: "tbl-old-writer" });
    const table = a.insertBlock("table", { cols: 2 });
    a.setTableColumnWidth(table, 0, 150);
    // The eager table writes the canonical map alone (no aux overhead).
    expect(auxSize(a)).toBe(0);
    // The old client's removeBlockAttr deletes the canonical storage only —
    // no aux entry stands to resurrect the removed width.
    stripWidthsMap(a, table);
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    expect(auxSize(a)).toBe(0);
    expect(validateDoc(a.toJSON())).toEqual([]);

    // A single-entry removal (the old client's column clear) deletes the
    // canonical entry alone — the fallback never stands in.
    const b = createDoc({ id: "tbl-old-writer-entry" });
    const other = b.insertBlock("table", { cols: 2 });
    b.setTableColumnWidth(other, 0, 150);
    b.setTableColumnWidth(other, 1, 220);
    const widths = widthsMapRawOf(b, other);
    const tableMap = b.raw.getMap("blocks").get(other);
    const columnIds = tableMap instanceof Y.Map ? (tableMap.get("columnOrder") as Y.Array<string>).toArray() : [];
    widths?.delete(columnIds[1]!);
    expect(jsonWidths(b.toJSON(), other)).toEqual([150, 100]);
    expect(auxSize(b)).toBe(0);
    expect(validateDoc(b.toJSON())).toEqual([]);
  });

  it("the widthless removeBlockAttr is a zero-update, zero-undo no-op (fresh and legacy)", () => {
    const { a, table } = seedTable("tbl-widthless-noop");
    let updates = 0;
    a.raw.on("update", () => {
      updates += 1;
    });
    const depth = undoManagerOf(a.raw).undoStack.length;
    a.removeBlockAttr(table, "columnWidths");
    expect(updates).toBe(0);
    expect(undoManagerOf(a.raw).undoStack.length).toBe(depth);
    // The eager container stands (the no-op destroys nothing)...
    expect(widthsMapRawOf(a, table) instanceof Y.Map).toBe(true);
    expect(validateDoc(a.toJSON())).toEqual([]);

    // The legacy widthless stand (no map, no aux entry) stands nothing
    // either — the removal is a no-op over the aux path as well.
    const base = seedTable("tbl-widthless-legacy");
    const legacy = loadDoc(legacyBytes(base.a, base.table));
    let legacyUpdates = 0;
    legacy.raw.on("update", () => {
      legacyUpdates += 1;
    });
    legacy.removeBlockAttr(base.table, "columnWidths");
    expect(legacyUpdates).toBe(0);
    expect(auxSize(legacy)).toBe(0);
    expect(validateDoc(legacy.toJSON())).toEqual([]);
  });

  it("the aux-only removal stands even when the attrs record is gone entirely", () => {
    const base = seedTable("tbl-aux-no-attrs");
    const a = loadDoc(legacyBytes(base.a, base.table));
    a.setTableColumnWidth(base.table, 0, 130);
    // The old-client shape: the attrs record stands no width map at all.
    const table = a.raw.getMap("blocks").get(base.table);
    if (table instanceof Y.Map) table.delete("attrs");
    expect(jsonWidths(a.toJSON(), base.table)).toEqual([130, 100]);
    a.removeBlockAttr(base.table, "columnWidths");
    expect(jsonWidths(a.toJSON(), base.table)).toBeUndefined();
    expect(auxSize(a)).toBe(1); // the marker stands; the width entry is cleared
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("removeBlockAttr keeps the canonical container for the next write", () => {
    const { a, table } = seedTable("tbl-container-keep");
    a.setTableColumnWidth(table, 0, 150);
    a.removeBlockAttr(table, "columnWidths");
    expect(jsonWidths(a.toJSON(), table)).toBeUndefined();
    expect(widthsMapRawOf(a, table) instanceof Y.Map).toBe(true);
    // The next write stands in the surviving container (no re-allocation).
    a.setTableColumnWidth(table, 0, 160);
    expect(jsonWidths(a.toJSON(), table)).toEqual([160, 100]);
    expect(auxSize(a)).toBe(0);
    expect(validateDoc(a.toJSON())).toEqual([]);
  });

  it("onChange reports the table once when an orphaned legacy width arrives, and again on its undo", () => {
    const base = seedTable("tbl-aux-observer");
    const bytes = legacyBytes(base.a, base.table);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.setTableColumnWidth(base.table, 0, 130); // A's fork: marker + aux + mirror
    const changes: Change[] = [];
    const off = a.onChange((change) => changes.push(change));
    // B's concurrent fork's write: its canonical mirror may be orphaned by
    // the lost map creation, so the aux entry is the only visible trace.
    b.setTableColumnWidth(base.table, 1, 240);
    a.applyUpdate(b.encode());
    expect(changes).toHaveLength(1);
    expect(changes[0]!.blockIds).toContain(base.table);
    expect(changes[0]!.metaChanged).toBe(false);
    expect(jsonWidths(a.toJSON(), base.table)).toEqual([130, 240]);
    // The undo of the orphan arrives the same way (the aux entry's delete).
    b.undo();
    a.applyUpdate(b.encode());
    expect(changes).toHaveLength(2);
    expect(changes[1]!.blockIds).toContain(base.table);
    expect(jsonWidths(a.toJSON(), base.table)).toEqual([130, 100]);
    // The exchange converges both replicas.
    exchange(a, b);
    expect(jsonWidths(b.toJSON(), base.table)).toEqual([130, 100]);
    expect(validateDoc(a.toJSON())).toEqual([]);
    off();
  });

  it("the aux observer stands no wire presence and releases on teardown", () => {
    const { a, table } = seedTable("tbl-aux-teardown");
    // A doc that never wrote the aux map carries no wire presence.
    expect(Y.encodeStateVector(a.raw).length).toBeGreaterThan(0);
    const bytesBefore = a.encode();
    const off = a.onChange(() => {});
    a.onChange(() => {})();
    off();
    expect(a.encode()).toEqual(bytesBefore);
    expect(auxSize(a)).toBe(0);
    // The eager table's width write reports through the canonical ops alone.
    const changes: Change[] = [];
    const sub = a.onChange((change) => changes.push(change));
    a.setTableColumnWidth(table, 0, 150);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.blockIds).toContain(table);
    sub();
  });
});
