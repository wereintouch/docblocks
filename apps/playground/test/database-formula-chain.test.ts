import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

async function setupFormulaHistory() {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seedTable(bridge);
  const { formulas, history } = bridge.extensions!;
  const describeTable = () => bridge.describeTable(tableId);
  return {
    bridge,
    tableId,
    describeTable,
    save: async (value: string, columnId?: string, name = "Computed") =>
      formulas!.saveFormula(
        tableId,
        {
          columnId,
          name,
          expr: { kind: "literal", type: "text", value },
          registryVersion: "registry-1",
          expectedSchemaRevision: (await describeTable()).schemaRevision,
        },
        ctx()
      ),
    reverse: async (operationId: string) => {
      const { token } = await history!.getInverse(tableId, { operationId });
      return history!.reverse(tableId, { token }, ctx());
    },
  };
}

describe("formula reversal chains", () => {
  it("undoes and redoes a creation and two replacements with fresh column and schema revisions", async () => {
    const { bridge, tableId, describeTable, save, reverse } = await setupFormulaHistory();
    const a = await save("A");
    const columnId = Object.keys(a.revisions)[0]!;
    const b = await save("B", columnId);
    const c = await save("C", columnId);
    const revisions = new Set([a.revisions[columnId], b.revisions[columnId], c.revisions[columnId]]);
    let schemaRevision = (await describeTable()).schemaRevision;
    const checkReversal = async (operationId: string, value?: string) => {
      const receipt = await reverse(operationId);
      const revision = receipt.revisions[columnId];
      expect(revision).toBeDefined();
      expect(revisions.has(revision)).toBe(false);
      revisions.add(revision);
      const table = await describeTable();
      expect(table.schemaRevision).not.toBe(schemaRevision);
      schemaRevision = table.schemaRevision;
      const column = table.columns.find(({ id }) => id === columnId);
      if (value === undefined) {
        expect(column).toBeUndefined();
      } else {
        expect(column).toMatchObject({ revision, formula: { expr: { kind: "literal", type: "text", value } } });
      }
      return receipt;
    };

    const undoC = await checkReversal(c.operationId, "B");
    await expect(
      bridge.updateColumn(
        tableId,
        columnId,
        { name: "Stale write" },
        { ...ctx(), expectedRevision: b.revisions[columnId] }
      )
    ).rejects.toMatchObject({ code: "conflict" });
    const undoB = await checkReversal(b.operationId, "A");
    const undoA = await checkReversal(a.operationId);

    await checkReversal(undoA.operationId, "A");
    await checkReversal(undoB.operationId, "B");
    await checkReversal(undoC.operationId, "C");
  });

  it("rejects an older inverse after a direct rename and rename-back of the restored column", async () => {
    const { bridge, tableId, save, reverse } = await setupFormulaHistory();
    const a = await save("A");
    const columnId = Object.keys(a.revisions)[0]!;
    const b = await save("B", columnId);
    await reverse(b.operationId);
    await bridge.updateColumn(tableId, columnId, { name: "Renamed" }, ctx());
    await bridge.updateColumn(tableId, columnId, { name: "Computed" }, ctx());
    const before = await bridge.snapshotTable(tableId, {});
    const observer = recordingObserver();
    const handle = bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);

    await expect(reverse(a.operationId)).rejects.toMatchObject({ code: "conflict" });
    expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
    expect(observer.envelopes).toEqual([]);
    handle.unsubscribe();
  });

  it("saves and reverses a name-only formula replacement", async () => {
    const { describeTable, save, reverse } = await setupFormulaHistory();
    const a = await save("A");
    const columnId = Object.keys(a.revisions)[0]!;
    const renamed = await save("A", columnId, "New name");
    const readColumn = async () => (await describeTable()).columns.find(({ id }) => id === columnId);
    const expr = { kind: "literal", type: "text", value: "A" };
    expect(await readColumn()).toMatchObject({ name: "New name", formula: { expr } });
    const undone = await reverse(renamed.operationId);
    expect(await readColumn()).toMatchObject({ name: "Computed", formula: { expr } });
    await reverse(undone.operationId);
    expect(await readColumn()).toMatchObject({ name: "New name", formula: { expr } });
  });
});
