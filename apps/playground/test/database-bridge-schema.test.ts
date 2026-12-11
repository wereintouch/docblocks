/** The in-memory reference bridge's conformance — the schema — the column lifecycle. */
import type { ColumnUpdatePatch } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

describe("the schema — the column lifecycle", () => {
  it("the create / update / delete / restore stand the events + the position's re-derivation", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    const observer = recordingObserver();
    const handle = bridge.subscribeTable(tableId, { afterSeq: 0 }, observer);
    const added = await bridge.createColumn(
      tableId,
      { column: { name: "Note", type: "text", position: 2, nullable: true }, afterColumnId: undefined },
      ctx()
    );
    expect(added.result.id).toBeDefined();
    // The update: the rename stands the name key (the name is an attribute).
    const updated = await bridge.updateColumn(tableId, added.result.id, { name: "Notes" }, ctx());
    expect(updated.result.name).toBe("Notes");
    // The delete: the soft-delete's stand (the restore's stand).
    const deleted = await bridge.deleteColumn(tableId, added.result.id, ctx());
    expect(deleted.result.columnId).toBe(added.result.id);
    const restored = await bridge.restoreDeletedColumn(tableId, added.result.id, ctx());
    expect(restored.result.id).toBe(added.result.id);
    // The no-op over the live column.
    const noOp = await bridge.restoreDeletedColumn(tableId, added.result.id, ctx());
    expect(noOp.result.id).toBe(added.result.id);
    const description = await bridge.describeTable(tableId);
    expect(description.columns.map((column) => column.name)).toEqual(["Name", "Age", "Notes"]);
    // The envelope's events stand the schema's mutations.
    const types = observer.envelopes.map((envelope) =>
      envelope.kind === "commit" ? envelope.events.map((event) => event.type) : []
    );
    expect(types.flat()).toContain("field.created");
    expect(types.flat()).toContain("field.updated");
    expect(types.flat()).toContain("field.deleted");
    expect(types.flat()).toContain("field.restored");
    handle.unsubscribe();
  });

  it("clears column settings atomically, publishing one revisioned update and replaying its receipt", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId: ageId } = await seedTable(bridge);
    await bridge.updateColumn(
      tableId,
      ageId,
      { numberDisplay: { decimals: 2 }, operators: ["is"], reference: { kind: "row", tableId, many: false } },
      ctx()
    );
    const before = await bridge.snapshotTable(tableId, {});
    const revision = before.columns.find((column) => column.id === ageId)!.revision;
    const observer = recordingObserver();
    const handle = bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);
    const patch = { name: "Years", clear: ["numberDisplay", "operators", "reference"] } satisfies ColumnUpdatePatch;
    const context = { ...ctx(), expectedRevision: revision };

    await expect(
      bridge.updateColumn(tableId, ageId, patch, { ...ctx(), expectedRevision: "stale" })
    ).rejects.toMatchObject({ code: "conflict" });
    for (const invalid of [
      { ...patch, position: -1 },
      { ...patch, numberDisplay: { decimals: 3 } },
      { ...patch, clear: ["numberDisplay", "name"] },
      { ...patch, clear: null },
    ]) {
      await expect(bridge.updateColumn(tableId, ageId, invalid as ColumnUpdatePatch, ctx())).rejects.toMatchObject({
        code: "validation",
      });
    }
    expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
    expect(observer.envelopes).toHaveLength(0);

    expect((await bridge.describeProtocol()).capabilities).toContain("columnSettingsReset");
    const receipt = await bridge.updateColumn(tableId, ageId, patch, context);
    expect(receipt.result).toMatchObject({ name: "Years" });
    expect(receipt.result).not.toHaveProperty("numberDisplay");
    expect(receipt.result).not.toHaveProperty("operators");
    expect(receipt.result).not.toHaveProperty("reference");
    expect(receipt.result).not.toHaveProperty("clear");
    expect(receipt.result.revision).not.toBe(revision);
    expect(receipt.revisions[ageId]).toBe(receipt.result.revision);
    expect(receipt.committedSeq).toBe(before.page.asOfSeq + 1);
    const after = await bridge.describeTable(tableId);
    expect(after.schemaRevision).not.toBe(before.schemaRevision);
    expect(after.columns.find((column) => column.id === ageId)).toEqual(receipt.result);
    expect(await bridge.updateColumn(tableId, ageId, patch, context)).toEqual(receipt);
    await expect(
      bridge.updateColumn(tableId, ageId, { ...patch, clear: ["numberDisplay"] }, context)
    ).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect(observer.envelopes).toHaveLength(1);
    expect(observer.envelopes[0]).toMatchObject({
      kind: "commit",
      events: [{ type: "field.updated", payload: { column: receipt.result, schemaRevision: after.schemaRevision } }],
    });
    const noOp = await bridge.updateColumn(tableId, ageId, patch, ctx());
    expect(noOp.committedSeq).toBe(receipt.committedSeq);
    expect(observer.envelopes).toHaveLength(1);
    handle.unsubscribe();
  });

  it("the table's rename + the no-op receipt stand the head's invariance", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const same = await bridge.renameTable(tableId, { name: "People" }, ctx());
    expect(same.result.name).toBe("People");
    expect(same.committedSeq).toBe(before.page.asOfSeq);
    const renamed = await bridge.renameTable(tableId, { name: "Folk" }, ctx());
    expect(renamed.committedSeq).toBe(before.page.asOfSeq + 1);
    const after = await bridge.snapshotTable(tableId, {});
    expect(after.table.name).toBe("Folk");
  });

  it("the system table stands hidden over the catalog and reachable by id", async () => {
    const bridge = createMemoryDatabaseBridge();
    const system = await bridge.createTable({ name: "Options", system: true }, ctx());
    const visible = await bridge.listTables();
    expect(visible.map((table) => table.id)).not.toContain(system.result.id);
    const description = await bridge.describeTable(system.result.id);
    expect(description.table.system).toBe(true);
  });

  it("stands the column patch's CAS (a stale expectedRevision rejects with conflict)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    const added = await bridge.createColumn(
      tableId,
      { column: { name: "Note", type: "text", position: 2, nullable: true } },
      ctx()
    );
    const columnId = added.result.id;
    const current = added.result.revision;
    // The live revision stands the write.
    const updated = await bridge.updateColumn(
      tableId,
      columnId,
      { name: "Notes" },
      {
        ...ctx(),
        expectedRevision: current,
      }
    );
    expect(updated.result.name).toBe("Notes");
    expect(updated.result.revision).not.toBe(current);
    // The stale revision stands the conflict (no silent overwrite).
    await expect(
      bridge.updateColumn(tableId, columnId, { name: "Stale" }, { ...ctx(), expectedRevision: current })
    ).rejects.toSatisfy((error: unknown) => (error as { code?: string }).code === "conflict");
    // The column stands the last committed name.
    const description = await bridge.describeTable(tableId);
    expect(description.columns.find((column) => column.id === columnId)?.name).toBe("Notes");
  });
});
