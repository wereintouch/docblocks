/** The in-memory reference bridge's conformance — the formulas extension
 *  (the registry-1 reference stand over the `formulaV1` capability): the
 *  registry's surface, the preview's stand, the saveFormula's create /
 *  replace, the computed cell's read-only gate, the `formula_error`'s
 *  filter's match, and the error's sort's stand. */
import { describe, expect, it } from "vitest";

import type { Expr, FormulaFunctionId } from "docblocks-react-ui";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import type { MemoryDatabaseBridge } from "../src/memory-bridge";
import { codeOf, ctx } from "./database-bridge-helpers";

const field = (columnId: string): Expr => ({ kind: "field", columnId });
const literal = (type: "integer" | "numeric" | "text", value: string): Expr => ({ kind: "literal", type, value });
const call = (fn: FormulaFunctionId, ...args: Expr[]): Expr => ({ kind: "call", fn, args });

/** Seeds the formula's stand table: the numeric's a / b columns + the
 *  text's label + the three rows (the value's / the zero's / the null's
 *  stands). */
async function seedFormulaTable(bridge: MemoryDatabaseBridge) {
  const tableReceipt = await bridge.createTable({ name: "Formula Table" }, ctx());
  const tableId = tableReceipt.result.id;
  const a = await bridge.createColumn(
    tableId,
    { column: { name: "A", type: "numeric", position: 0, nullable: true } },
    ctx()
  );
  const b = await bridge.createColumn(
    tableId,
    { column: { name: "B", type: "numeric", position: 1, nullable: true } },
    ctx()
  );
  const label = await bridge.createColumn(
    tableId,
    { column: { name: "Label", type: "text", position: 2, nullable: true } },
    ctx()
  );
  await bridge.batchRows(
    tableId,
    {
      ops: [
        { op: "create", row: { [a.result.id]: "6", [b.result.id]: "3", [label.result.id]: "one" }, beforeRowId: null },
        { op: "create", row: { [a.result.id]: "10", [b.result.id]: "0", [label.result.id]: "two" }, beforeRowId: null },
        { op: "create", row: { [a.result.id]: null, [b.result.id]: "1", [label.result.id]: null }, beforeRowId: null },
      ],
    },
    ctx()
  );
  return { tableId, a: a.result.id, b: b.result.id, label: label.result.id };
}

describe("the formulas extension (the registry-1's reference stand)", () => {
  it("advertises the capability and the registry's surface", async () => {
    const bridge = createMemoryDatabaseBridge();
    const protocol = await bridge.describeProtocol();
    expect(protocol.capabilities).toContain("formulaV1");
    const formulas = bridge.extensions!.formulas!;
    expect(formulas).toBeDefined();
    const registry = await formulas!.getFormulaRegistry();
    expect(registry.version).toBe("registry-1");
    expect(registry.functions.map((descriptor) => descriptor.id).sort()).toEqual(
      [
        "add", "sub", "mul", "div", "round", "eq", "ne", "lt", "lte", "gt", "gte",
        "if", "concat", "is_empty", "coalesce",
      ].sort()
    );
    expect(registry.limits).toEqual({ maxDepth: 32, maxNodes: 256, maxLiteralBytes: 4096 });
  });

  it("the preview stands the result's type, the samples and the diagnostics", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const formulas = bridge.extensions!.formulas!;
    const preview = await formulas.previewFormula(tableId, {
      expr: call("div", field(a), field(b)),
      registryVersion: "registry-1",
    });
    expect(preview.resultType).toBe("numeric");
    expect(preview.diagnostics).toEqual([]);
    expect(preview.samples).toHaveLength(3);
    expect(preview.samples.map((sample) => (sample.error !== undefined ? sample.error.code : sample.value))).toEqual([
      "2",
      "division_by_zero",
      null,
    ]);
    // The static rejection stands the diagnostic + the null's result type.
    const rejected = await formulas!.previewFormula(tableId, {
      expr: call("add", field(a), literal("text", "x")),
      registryVersion: "registry-1",
    });
    expect(rejected.resultType).toBeNull();
    expect(rejected.diagnostics.some((diagnostic) => diagnostic.code === "invalid_argument_type")).toBe(true);
    expect(rejected.samples).toEqual([]);
  });

  it("the saveFormula's create stands the computed column over the wire", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    const formulas = bridge.extensions!.formulas!;
    const receipt = await formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    expect(receipt.result.reversible).toBe(true);
    const snapshot = await bridge.snapshotTable(tableId, {});
    const computed = snapshot.columns.find((column) => column.name === "Ratio");
    expect(computed?.type).toBe("numeric");
    expect(computed?.formula?.registryVersion).toBe("registry-1");
    const cells = snapshot.page.rows.map((row) => row.cells[computed!.id]);
    const errors = snapshot.page.rows.map((row) => row.cellErrors?.[computed!.id]?.code ?? null);
    expect(cells).toEqual(["2", null, null]);
    expect(errors).toEqual([null, "division_by_zero", null]);
  });

  it("the computed cell's write rejects computed_column_read_only", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    const save = await bridge.extensions!.formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    const computedId = Object.keys(save.revisions)[0]!;
    const firstRow = (await bridge.snapshotTable(tableId, {})).page.rows[0]!;
    const rejected = await bridge
      .batchRows(
        tableId,
        { ops: [{ op: "update", rowId: firstRow.id, expectedRevision: firstRow.revision, cells: { [computedId]: "99" } }] },
        ctx()
      )
      .catch((operationError: unknown) => operationError);
    expect(codeOf(rejected)).toBe("validation");
    expect((rejected as { details?: { reason?: string } }).details?.reason).toBe("computed_column_read_only");
    // The cell keeps its computed stand (the write's no-effect).
    const after = (await bridge.snapshotTable(tableId, {})).page.rows[0]!;
    expect(after.cells[computedId]).toBe("2");
  });

  it("the formula_error's filter matches the errored cell (the empty's non-match)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    const save = await bridge.extensions!.formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    const computedId = Object.keys(save.revisions)[0]!;
    const errored = await bridge.snapshotTable(tableId, {
      filter: { logic: "and", conditions: [{ columnId: computedId, op: "formula_error" }] },
    });
    expect(errored.page.rows).toHaveLength(1);
    expect(errored.page.rows[0]!.cellErrors?.[computedId]?.code).toBe("division_by_zero");
    // The `empty` matches the null's row, never the errored's.
    const empty = await bridge.snapshotTable(tableId, {
      filter: { logic: "and", conditions: [{ columnId: computedId, op: "empty" }] },
    });
    expect(empty.page.rows).toHaveLength(1);
    expect(empty.page.rows[0]!.cells[computedId]).toBeNull();
    expect(empty.page.rows[0]!.cellErrors?.[computedId]).toBeUndefined();
    // The operator over the plain column rejects (the declared catalog's stand).
    const invalid = await bridge
      .snapshotTable(tableId, { filter: { logic: "and", conditions: [{ columnId: a, op: "formula_error" }] } })
      .catch((operationError: unknown) => operationError);
    expect(codeOf(invalid)).toBe("invalid_operator");
  });

  it("the errored stand trails the values and the null in both directions", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    const save = await bridge.extensions!.formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    const computedId = Object.keys(save.revisions)[0]!;
    const snapshot = await bridge.snapshotTable(tableId, {});
    const byCell = (value: unknown) => snapshot.page.rows.find((row) => row.cells[computedId] === value)!;
    const valueRow = byCell("2").id;
    const errorRow = snapshot.page.rows.find((row) => row.cellErrors?.[computedId])!.id;
    const nullRow = snapshot.page.rows.find(
      (row) => row.cells[computedId] === null && row.cellErrors?.[computedId] === undefined
    )!.id;
    const ascending = await bridge.snapshotTable(tableId, {
      sort: [{ fieldId: computedId, direction: "asc" }],
    });
    expect(ascending.page.rows.map((row) => row.id)).toEqual([valueRow, nullRow, errorRow]);
    const descending = await bridge.snapshotTable(tableId, {
      sort: [{ fieldId: computedId, direction: "desc" }],
    });
    expect(descending.page.rows.map((row) => row.id)).toEqual([valueRow, nullRow, errorRow]);
  });

  it("the saveFormula's replace stands the type change (the column's own stand)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b, label } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    const formulas = bridge.extensions!.formulas!;
    const created = await formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    const computedId = Object.keys(created.revisions)[0]!;
    const afterCreate = await bridge.describeTable(tableId);
    const replaced = await formulas!.saveFormula(
      tableId,
      {
        expr: call("concat", field(label), literal("text", "!")),
        registryVersion: "registry-1",
        name: "Ratio",
        columnId: computedId,
        expectedSchemaRevision: afterCreate.schemaRevision,
      },
      ctx()
    );
    expect(replaced.result.reversible).toBe(true);
    const after = await bridge.describeTable(tableId);
    const column = after.columns.find((entry) => entry.id === computedId)!;
    expect(column.type).toBe("text");
    expect(column.formula?.expr).toEqual(call("concat", field(label), literal("text", "!")));
    const snapshot = await bridge.snapshotTable(tableId, {});
    const cells = snapshot.page.rows.map((row) => row.cells[computedId]);
    expect(cells).toEqual(["one!", "two!", null]);
    // The stale schema revision's CAS rejects the replace.
    const stale = await formulas!
      .saveFormula(
        tableId,
        {
          expr: call("round", field(a), literal("integer", "1")),
          registryVersion: "registry-1",
          name: "Ratio",
          columnId: computedId,
          expectedSchemaRevision: describe.schemaRevision,
        },
        ctx()
      )
      .catch((operationError: unknown) => operationError);
    expect(codeOf(stale)).toBe("conflict");
  });

  it("the snapshot's capture keeps no computed cell (the restore's stand)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, a, b } = await seedFormulaTable(bridge);
    const describe = await bridge.describeTable(tableId);
    await bridge.extensions!.formulas!.saveFormula(
      tableId,
      {
        expr: call("div", field(a), field(b)),
        registryVersion: "registry-1",
        name: "Ratio",
        expectedSchemaRevision: describe.schemaRevision,
      },
      ctx()
    );
    const snapshot = (bridge as MemoryDatabaseBridge).captureSnapshot();
    const table = snapshot.tables.find((entry) => entry.id === tableId)!;
    expect(table.columns.some((column) => column.formula !== undefined)).toBe(true);
    for (const row of table.rows) {
      for (const column of table.columns.filter((entry) => entry.formula !== undefined)) {
        expect(row.cells[column.id]).toBeUndefined();
      }
    }
  });
});
