import { expect, it } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";

async function setup() {
  const source = withFormulaProjection(createMemoryDatabaseBridge());
  const handle = await source.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
  const id = (await handle.createTable({ name: "Codes" }, ctx())).result.id;
  const column = (
    await handle.createColumn(id, { column: { name: "Code", type: "text", nullable: true, position: 0 } }, ctx())
  ).result.id;
  const rowId = (await handle.batchRows(id, { ops: [{ op: "create", row: { [column]: "001" } }] }, ctx())).result
    .rows[0]!.id;
  const conversions = handle.extensions!.conversions!;
  const { previewId } = await conversions.previewConversion(id, column, { target: { type: "integer" } });
  const { operationId } = await conversions.applyConversion(id, column, { previewId }, ctx());
  const history = handle.extensions!.history!;
  const key = await history.getInverse(id, { operationId });
  return {
    id,
    column,
    rowId,
    handle,
    undo: () => history.reverse(id, key, ctx()),
    snapshot: () => handle.snapshotTable(id, {}),
  };
}

it("only advertises conversions on the exact demo projection", async () => {
  const classic = createMemoryDatabaseBridge();
  expect(classic.extensions?.conversions).toBeUndefined();
  expect((await classic.describeProtocol()).capabilities).not.toContain("columnConversionV1");
  const { handle } = await setup();
  expect((await handle.describeProtocol()).capabilities).toContain("columnConversionV1");
});

it("rejects undo after a cell changed and changed back, without changing its value or head", async () => {
  const { id, column, rowId, handle, undo, snapshot } = await setup();
  for (const value of ["2", "1"])
    await handle.batchRows(id, { ops: [{ op: "update", rowId, cells: { [column]: value } }] }, ctx());
  const before = await snapshot();
  await expect(undo()).rejects.toMatchObject({ code: "conflict" });
  expect(await snapshot()).toEqual(before);
});

it("does not count rolled-back changes against the inverse", async () => {
  const { id, column, rowId, handle, undo, snapshot } = await setup();
  await expect(
    handle.batchRows(
      id,
      {
        ops: [
          { op: "update", rowId, cells: { [column]: "2" } },
          { op: "delete", rowId: "missing" },
        ],
      },
      ctx()
    )
  ).rejects.toMatchObject({ code: "not_found" });
  await undo();
  expect((await snapshot()).page.rows[0]!.cells[column]).toBe("001");
});
