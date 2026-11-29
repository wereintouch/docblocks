import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DatabaseAttrs, DatabaseBlock, DatabaseFilterPayload } from "../src/schema";

/**
 * The database block's `filter` view attr: the recursive and/or payload —
 * the and/or logic, the condition shape, the bounded recursion depth, and
 * the strict attrs guard over insert / updateBlock.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

const expectThrows = (fn: () => unknown, ctor: new (message: string) => Error): Error => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ctor) return error;
    throw error;
  }
  throw new Error(`Expected ${ctor.name} but nothing was thrown.`);
};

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

describe("the filter payload (the recursive and/or)", () => {
  it("a nested and/or payload is valid", () => {
    const filter: DatabaseFilterPayload = {
      logic: "and",
      conditions: [{ columnId: "a", op: "eq", value: 1 }],
      groups: [
        {
          logic: "or",
          conditions: [],
          groups: [{ logic: "and", conditions: [{ columnId: "b", op: "not-empty" }] }],
        },
      ],
    };
    expect(validate(external({ filter }))).toEqual([]);
  });

  it("a missing groups (or null) is valid", () => {
    expect(validate(external({ filter: { logic: "or", conditions: [{ columnId: "a", op: "eq" }] } }))).toEqual([]);
    expect(validate(external({ filter: { logic: "and", conditions: [], groups: null } }))).toEqual([]);
  });

  it("rejects a non-object filter", () => {
    const errors = validate(external({ filter: [1, 2, 3] }));
    expect(errors.some((error) => error.includes("The filter must be a plain object"))).toBe(true);
  });

  it("rejects a bad logic", () => {
    const errors = validate(external({ filter: { logic: "xor", conditions: [] } }));
    expect(errors.some((error) => error.includes('must be "and" or "or"'))).toBe(true);
  });

  it("rejects a non-array conditions", () => {
    const errors = validate(external({ filter: { logic: "and", conditions: "nope" } }));
    expect(errors.some((error) => error.includes("conditions must be an array"))).toBe(true);
  });

  it("rejects a condition missing the columnId or the op", () => {
    expect(validate(external({ filter: { logic: "and", conditions: [{ op: "eq" }] } }))).not.toEqual([]);
    expect(validate(external({ filter: { logic: "and", conditions: [{ columnId: "a" }] } }))).not.toEqual([]);
    // An empty columnId / op is rejected (nonEmpty).
    expect(validate(external({ filter: { logic: "and", conditions: [{ columnId: "", op: "eq" }] } }))).not.toEqual([]);
  });

  it("rejects a non-array / non-null groups", () => {
    const errors = validate(external({ filter: { logic: "and", conditions: [], groups: 5 } }));
    expect(errors.some((error) => error.includes("groups must be an array or null"))).toBe(true);
  });

  it("bounds the recursion depth (a too-deep group is rejected)", () => {
    // Build a chain deeper than the cap (MAX_DATABASE_FILTER_DEPTH = 8).
    let payload: DatabaseFilterPayload = { logic: "and", conditions: [{ columnId: "a", op: "eq" }] };
    for (let i = 0; i < 12; i += 1) {
      payload = { logic: "or", conditions: [], groups: [payload] };
    }
    const errors = validate(external({ filter: payload }));
    expect(errors.some((error) => error.includes("maximum recursion depth"))).toBe(true);
  });

  it("the invalid filter is rejected on insert (the strict attrs guard)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    expectThrows(
      () =>
        doc.insertBlock("database", {
          tableId: "t1",
          filter: { logic: "bad", conditions: [] },
        } as unknown as DatabaseAttrs),
      InvalidAttrsError
    );
  });

  it("the invalid filter is rejected on updateBlock (the command-level attrs guard)", () => {
    const doc: Doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const id = doc.insertBlock("database", { tableId: "t1" });
    // The filter-only patch stands the recursive check too (the columns /
    // tableId patch guard alone would let it through).
    const err = expectThrows(
      () => doc.updateBlock(id, { filter: { logic: "xor", conditions: [] } } as unknown as DatabaseAttrs),
      InvalidAttrsError
    );
    expect(err.message).toContain('must be "and" or "or"');
    // The doc stands (the pre-patch attrs are untouched).
    expect((doc.getBlock(id) as DatabaseBlock).attrs?.filter).toBeUndefined();
    // A valid filter patch stands (the guard is not over-strict).
    doc.updateBlock(id, { filter: { logic: "and", conditions: [{ columnId: "a", op: "eq", value: 1 }] } });
    expect(validateDoc(doc.toJSON())).toEqual([]);
  });
});
