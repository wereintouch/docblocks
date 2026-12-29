import { describe, expect, it } from "vitest";

import type { DatabaseSummary } from "docblocks-core";

import type { BridgeColumn, RowWire } from "../src/database/bridge";
import { summarizeRows, summaryOps } from "../src/database/bridge/summaries";

const BASE_OPS = ["countEmpty", "countFilled", "percentEmpty", "percentFilled", "unique"] as const;
const NUMBER_OPS = ["max", "min", "average", "sum", "median"] as const;
const DATE_OPS = ["earliest", "latest"] as const;
const AMOUNT = { id: "amount", name: "Amount", type: "numeric" } satisfies BridgeColumn;
const EXACT_AMOUNT = { ...AMOUNT, exactNumber: "numeric" } satisfies BridgeColumn;
const RATING = { id: "rating", name: "Rating", type: "rating" } satisfies BridgeColumn;
const LINKS = { id: "links", name: "Links", type: "integer[]", refKind: "row", refMany: true } satisfies BridgeColumn;
const DATE = { id: "date", name: "Date", type: "date" } satisfies BridgeColumn;
const DATETIME = { id: "time", name: "Time", type: "timestamptz" } satisfies BridgeColumn;
const ID = { id: "id", name: "ID", type: "numeric", system: "id" } satisfies BridgeColumn;
const CREATED = { id: "created", name: "Created", type: "text", system: "created" } satisfies BridgeColumn;
const UPDATED = { id: "updated", name: "Updated", type: "text", system: "updated" } satisfies BridgeColumn;

function row(cells: RowWire["cells"], id = "row"): RowWire {
  return { id, orderKey: 0, revision: "1", cells };
}

function valuesFor(column: BridgeColumn, rows: readonly RowWire[], ops: readonly DatabaseSummary["op"][]) {
  const requests = ops.map((op) => ({ columnId: column.id, op }));
  return summarizeRows([column], rows, requests).map(({ value }) => value);
}

describe("summary operation availability", () => {
  it("uses effective column types and does not offer arithmetic or date extrema on references", () => {
    expect(summaryOps(AMOUNT)).toEqual([...BASE_OPS, ...NUMBER_OPS]);
    expect(summaryOps(EXACT_AMOUNT)).toEqual([...BASE_OPS, ...NUMBER_OPS]);
    expect(summaryOps(RATING)).toEqual([...BASE_OPS, ...NUMBER_OPS]);
    expect(summaryOps(DATE)).toEqual([...BASE_OPS, ...DATE_OPS]);
    expect(summaryOps(DATETIME)).toEqual([...BASE_OPS, ...DATE_OPS]);
    expect(summaryOps(CREATED)).toEqual([...BASE_OPS, ...DATE_OPS]);
    expect(summaryOps(UPDATED)).toEqual([...BASE_OPS, ...DATE_OPS]);
    expect(summaryOps(ID)).toEqual(BASE_OPS);
    expect(summaryOps(LINKS)).toEqual(BASE_OPS);
    expect(summaryOps({ ...DATE, refKind: "enum" })).toEqual(BASE_OPS);
    expect(summaryOps({ ...AMOUNT, type: "boolean" })).toEqual(BASE_OPS);
  });
});

describe("summarizing wire rows", () => {
  it("counts missing, null, empty strings and empty arrays but keeps false, zero and whitespace", () => {
    const column = { id: "value", name: "Value", type: "text" };
    const rows = [row({}), ...[null, "", [], false, 0, " ", "0"].map((value) => row({ value }))];
    expect(valuesFor(column, rows, BASE_OPS)).toEqual([4, 4, 50, 50, 4]);
    expect(valuesFor(column, [], BASE_OPS)).toEqual([0, 0, 0, 0, 0]);
  });

  it("compares multi-reference values as sets of whole IDs without mutating their arrays", () => {
    const ids = Object.freeze(["b", "a", "b"]);
    const rows = [ids, ["a", "b"], ["a,b"], ["b"], [], null].map((links) => row({ links }));
    expect(valuesFor(LINKS, rows, BASE_OPS)).toEqual([2, 4, 100 / 3, 200 / 3, 3]);
    expect(ids).toEqual(["b", "a", "b"]);
  });

  it("reads only own wire entries for opaque column IDs", () => {
    const column = { id: "constructor", name: "Value", type: "text" };
    const rows = [row({}), { ...row({ constructor: "value" }), cellErrors: {} }];
    expect(valuesFor(column, rows, BASE_OPS)).toEqual([1, 1, 50, 50, 1]);
  });

  it("excludes formula errors rather than treating them as empty or including them in percentages", () => {
    const formula = { ...AMOUNT, computed: true } satisfies BridgeColumn;
    const error = { code: "division_by_zero" };
    const errored = { ...row({ amount: null }), cellErrors: { amount: error } };
    const anotherError = { ...row({ amount: 2 }), cellErrors: { other: error } };
    const rows = [errored, anotherError, row({ amount: null })];
    expect(valuesFor(formula, rows, [...BASE_OPS, ...NUMBER_OPS])).toEqual([1, 1, 50, 50, 1, 2, 2, 2, 2, 2]);
    expect(valuesFor(formula, [errored], BASE_OPS)).toEqual([0, 0, 0, 0, 0]);
  });

  it("summarizes system fields instead of stored cells and keeps the original datetime string", () => {
    const earliest = "2026-01-02T00:01:00+02:00";
    const latest = "2026-01-01T22:02:00Z";
    const cells = { created: "2000-01-01", updated: latest, id: "not the row ID" };
    const rows = [
      { ...row(cells, "r1"), createdAt: latest, updatedAt: earliest },
      { ...row(cells, "r2"), createdAt: earliest },
    ];
    expect(valuesFor(ID, rows, BASE_OPS)).toEqual([0, 2, 0, 100, 2]);
    expect(valuesFor(CREATED, rows, DATE_OPS)).toEqual([earliest, latest]);
    expect(valuesFor(UPDATED, rows, [...BASE_OPS, ...DATE_OPS])).toEqual([1, 1, 50, 50, 1, earliest, earliest]);
  });

  it("compares calendar dates and datetime fractions below a millisecond", () => {
    const dates = ["2026-07-12", null, "2026-02-01", "not a date"].map((date) => row({ date }));
    expect(valuesFor(DATE, dates, DATE_OPS)).toEqual(["2026-02-01", "2026-07-12"]);
    expect(valuesFor(DATE, [row({ date: null })], DATE_OPS)).toEqual([null, null]);
    const earlier = "2026-02-01T00:00:00.001001Z";
    const later = "2026-01-31T23:00:00.001002-01:00";
    const rows = [later, earlier].map((time) => row({ time }));
    expect(valuesFor(DATETIME, rows, DATE_OPS)).toEqual([earlier, later]);
  });

  it("skips missing columns and obsolete operations without reordering valid requests", () => {
    const requests: DatabaseSummary[] = [
      { columnId: "missing", op: "sum" },
      { columnId: DATE.id, op: "sum" },
      { columnId: DATE.id, op: "countFilled" },
      { columnId: AMOUNT.id, op: "median" },
      { columnId: DATE.id, op: "earliest" },
    ];
    const rows = [row({ amount: 2, date: "2026-01-01" })];
    expect(summarizeRows([AMOUNT, DATE], rows, requests)).toEqual([
      { columnId: DATE.id, op: "countFilled", value: 1 },
      { columnId: AMOUNT.id, op: "median", value: 2 },
      { columnId: DATE.id, op: "earliest", value: "2026-01-01" },
    ]);
  });
});

describe("numeric summaries", () => {
  it("aggregates finite classic numbers only and uses zero for an empty sum", () => {
    const rows = [8, null, "3", 1, Infinity, NaN, -2, 2].map((amount) => row({ amount }));
    expect(valuesFor(AMOUNT, rows, NUMBER_OPS)).toEqual([8, -2, 2.25, 9, 1.5]);
    expect(valuesFor(AMOUNT, [row({ amount: null })], NUMBER_OPS)).toEqual([null, null, null, 0, null]);
    expect(valuesFor(RATING, [row({ rating: 5 }), row({ rating: 1 }), row({ rating: 2 })], NUMBER_OPS)).toEqual([
      5,
      1,
      8 / 3,
      8,
      2,
    ]);
  });

  it("does not overflow exact sums or coerce exact values to binary floating point", () => {
    const integer = { ...AMOUNT, exactNumber: "integer" } satisfies BridgeColumn;
    const rows = ["9223372036854775807", "9223372036854775806", 1].map((amount) => row({ amount }));
    expect(valuesFor(integer, rows, NUMBER_OPS)).toEqual([
      "9223372036854775807",
      "9223372036854775806",
      "9223372036854775806.5",
      "18446744073709551613",
      "9223372036854775806.5",
    ]);
    const widest = "9".repeat(1000);
    const large = [row({ amount: widest }), row({ amount: "1" })];
    expect(valuesFor(EXACT_AMOUNT, large, ["sum"])).toEqual([`1${"0".repeat(1000)}`]);
    expect(valuesFor(EXACT_AMOUNT, [], NUMBER_OPS)).toEqual([null, null, null, "0", null]);
  });

  it("aligns decimal scales and keeps the exact odd median", () => {
    const rows = ["-0.1", "1.025", "0.0000000000000000001"].map((amount) => row({ amount }));
    expect(valuesFor(EXACT_AMOUNT, rows, NUMBER_OPS)).toEqual([
      "1.025",
      "-0.1",
      "0.308333333333333333",
      "0.9250000000000000001",
      "0.0000000000000000001",
    ]);
  });

  it.each([
    ["0.000000000000000001", "0.000000000000000001"],
    ["-0.000000000000000001", "-0.000000000000000001"],
    ["-0.0000000000000000009", "0"],
  ])("rounds average and even median at 18 fractional places for %s", (amount, expected) => {
    expect(valuesFor(EXACT_AMOUNT, [row({ amount: "0" }), row({ amount })], ["average", "median"])).toEqual([
      expected,
      expected,
    ]);
  });
});
