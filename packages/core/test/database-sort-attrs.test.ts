import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc, fromJSON } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DatabaseBlock } from "../src/schema";

/**
 * The database block's `sort` view attr: the ordered sort keys (the first
 * key is the primary one) — the round-trip over the block's data and the
 * empty array as the "no sort" view state; the payload's shape is checked
 * by the validator's database branch.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

/** The strict validator on a single-block doc JSON (the block at `db`). */
const validate = (block: Record<string, unknown>): string[] => {
  const json = {
    v: 1,
    id: "r",
    title: "T",
    createdAt: CREATED_AT,
    blocks: {
      r: { type: "root", children: ["db"] },
      db: block,
    },
  };
  return validateDoc(json).map((error) => error.message);
};

const external = (attrs: Record<string, unknown>): Record<string, unknown> => ({
  type: "database",
  attrs: { tableId: "t1", ...attrs },
  rows: {},
  rowOrder: [],
});

describe("the sort payload (the ordered keys)", () => {
  it("stands the keys' order over the round-trip and the empty array as the no-sort view state", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const db = doc.insertBlock("database", { tableId: "t1", sort: [] });
    expect((doc.getBlock(db)! as DatabaseBlock).attrs.sort).toEqual([]);
    doc.updateBlock(db, { sort: [{ columnId: "b", direction: "desc" }] });
    const restored = (fromJSON(JSON.parse(JSON.stringify(doc.toJSON()))).getBlock(db)! as DatabaseBlock).attrs;
    expect(restored.sort).toEqual([{ columnId: "b", direction: "desc" }]);
  });

  it("rejects an invalid sort-only patch without creating a transaction", () => {
    const source = createDoc({ id: "sort-patch" });
    const db = source.insertBlock("database", { tableId: "t1" });
    const doc = fromJSON(source.toJSON());
    const before = doc.encode();
    let updates = 0;
    doc.raw.on("update", () => updates++);
    expect(() => doc.updateBlock(db, { sort: [{ columnId: "", direction: "asc" }] })).toThrow(InvalidAttrsError);
    expect(doc.encode()).toEqual(before);
    expect(doc.canUndo).toBe(false);
    expect(updates).toBe(0);
  });

  it("rejects a non-array / a malformed key / a non-asc-desc direction", () => {
    expect(validate(external({ sort: "b" }))).toContain('The sort must be an array of keys (got "b").');
    expect(validate(external({ sort: ["b"] }))).toContain('A sort key must be a plain object (got "b").');
    // The insert's strict validator throws the typed error (the same branch).
    const doc: Doc = createDoc({ id: "doc-2", createdAt: CREATED_AT });
    expect(() => doc.insertBlock("database", { tableId: "t1", sort: [{ columnId: "", direction: "asc" }] })).toThrow(
      InvalidAttrsError
    );
    expect(() =>
      doc.insertBlock("database", {
        tableId: "t1",
        sort: [{ columnId: "a", direction: "sideways" as "asc" }],
      })
    ).toThrow(InvalidAttrsError);
  });
});
