import { describe, expect, it } from "vitest";

import { queryNextPage, snapshotTable } from "../src/memory-bridge/bridge-snapshot";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import type { MemoryRow } from "../src/memory-bridge/models";
import { semanticsOf } from "../src/memory-bridge/query";

function setup() {
  const core = buildCore({ cursorKey: "exact-test" });
  const id = createTable(core, { name: "Numbers" }, { operationId: "create", issuedAt: "2026-01-01T00:00:00Z" }).result
    .id;
  const table = core.tableOf(id);
  table.columns = [
    { id: "amount", name: "Amount", type: "numeric", position: 0, nullable: true, revision: "1" },
    {
      id: "derived",
      name: "Derived",
      type: "numeric",
      position: 1,
      nullable: true,
      revision: "1",
      formula: { registryVersion: "registry-1", expr: { kind: "field", columnId: "amount" } },
    },
  ];
  table.rows = [
    "9007199254740992.000000000000000002",
    "9007199254740992",
    "9007199254740992.000000000000000001",
    null,
  ].map((value, i): MemoryRow => ({
    id: `r${i}`,
    orderKey: i,
    cells: { amount: value },
    revision: "1",
    deletedAt: null,
    deletedRevision: null,
    createdAt: "",
    updatedAt: "",
  }));
  return { core, id };
}

describe("exact numeric queries", () => {
  it.each(["amount", "derived"])("filters and paginates exact values in %s", async (columnId) => {
    const { core, id } = setup();
    const query = {
      filter: {
        logic: "and" as const,
        conditions: [{ columnId, op: ">=", value: "9007199254740992.000000000000000001" }],
      },
      sort: [{ fieldId: columnId, direction: "asc" as const }],
      limit: 1,
    };
    const first = await snapshotTable(core, id, query, true);
    expect(first.page.rows.map((row) => row.id)).toEqual(["r2"]);
    const next = await queryNextPage(
      core,
      id,
      { cursor: first.page.nextCursor!, asOfSeq: first.page.asOfSeq, queryFingerprint: first.page.queryFingerprint },
      true
    );
    expect(next.rows.map((row) => row.id)).toEqual(["r0"]);
  });

  it("handles range, null, and valueless predicates and declares list operands", async () => {
    const { core, id } = setup();
    const read = (op: string, value?: unknown) =>
      snapshotTable(
        core,
        id,
        {
          filter: { logic: "and", conditions: [{ columnId: "amount", op, ...(value !== undefined ? { value } : {}) }] },
        },
        true
      );
    expect(
      (
        await read("between", ["9007199254740992.000000000000000001", "9007199254740992.000000000000000002"])
      ).page.rows.map((row) => row.id)
    ).toEqual(["r0", "r2"]);
    expect((await read("is", null)).page.rows.map((row) => row.id)).toEqual(["r3"]);
    expect((await read("empty")).page.rows.map((row) => row.id)).toEqual(["r3"]);
    await expect(read("empty", "1")).rejects.toMatchObject({ code: "invalid_filter" });
    const semantics = (await read("not empty")).page.semantics;
    expect(semantics.operatorsByColumnType.numeric?.find((operator) => operator.id === "between")?.valueKind).toBe(
      "list"
    );
    await expect(snapshotTable(core, id, {})).rejects.toMatchObject({ code: "protocol_mismatch" });
    const classic = semanticsOf(core.tableOf(id));
    expect(classic.operatorsByColumnType.numeric?.find((operator) => operator.id === "between")?.valueKind).toBe(
      "scalar"
    );
  });

  it.each([1, "01", "1.0", "-0", ["1", "01"]])("rejects invalid operands: %s", async (value) => {
    const { core, id } = setup();
    const op = Array.isArray(value) ? "between" : "is";
    await expect(
      snapshotTable(core, id, { filter: { logic: "and", conditions: [{ columnId: "amount", op, value }] } }, true)
    ).rejects.toMatchObject({ code: "invalid_filter" });
  });
});
