import { describe, expect, it } from "vitest";

import { createColumn } from "../src/memory-bridge/bridge-schema";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildConversions } from "../src/memory-bridge/conversion-engine";
import { buildCore } from "../src/memory-bridge/core";
import { buildSaveFormula } from "../src/memory-bridge/save-formula";
import { getViewStore } from "../src/memory-bridge/views";
import { ctx } from "./database-bridge-helpers";

const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };

async function setup() {
  const core = buildCore();
  const tableId = createTable(core, { name: "Table" }, ctx()).result.id;
  const columnId = createColumn(
    core,
    tableId,
    { column: { name: "Value", type: "text", position: 0, nullable: true } },
    ctx()
  ).result.id;
  const store = getViewStore(core);
  const a = store.session({ ownerId: "a", sessionId: "a", grants });
  const b = store.session({ ownerId: "b", sessionId: "b", grants });
  const reverse = async (operationId: string) => {
    const { token } = await core.history.extension.getInverse(tableId, { operationId });
    return core.history.extension.reverse(tableId, { token }, ctx());
  };
  return { core, tableId, columnId, store, a, b, reverse };
}

describe("saved filter repair history", () => {
  it("repairs all owners and restores nested filters through undo and redo", async () => {
    const h = await setup();
    const common = (await h.a.listViews(h.tableId)).common;
    const filter = {
      logic: "or" as const,
      conditions: [{ columnId: "other", op: "empty" }],
      groups: [{ logic: "and" as const, conditions: [{ columnId: h.columnId, op: "eq", value: "001" }] }],
    };
    const config = { ...common.config, filter, sort: [{ fieldId: h.columnId, direction: "asc" as const }] };
    const personal = await h.b.createView(h.tableId, { name: "Private", config }, ctx());
    await h.a.saveView(h.tableId, common.id, { name: common.name, config, expectedRevision: common.revision }, ctx());
    const before = h.store.entries(h.tableId);
    const conversions = buildConversions(h.core, "a");
    const preview = await conversions.previewConversion(h.tableId, h.columnId, { target: { type: "integer" } });
    expect(preview.dependencies).toEqual([{ kind: "filter", scope: "common" }]);
    const own = await buildConversions(h.core, "b").previewConversion(h.tableId, h.columnId, {
      target: { type: "integer" },
    });
    expect(own.dependencies).toEqual([
      { kind: "filter", scope: "common" },
      { kind: "filter", scope: "personal" },
    ]);
    const applied = await conversions.applyConversion(h.tableId, h.columnId, { previewId: preview.previewId }, ctx());
    const pruned = h.store.entries(h.tableId);
    for (const entry of pruned) {
      expect(entry.view.config.filter).toEqual({
        logic: "or",
        conditions: [{ columnId: "other", op: "empty" }],
        groups: [],
      });
      expect(entry.view.config.sort).toEqual(config.sort);
      expect(entry.view.revision).not.toBe(before.find(({ view }) => view.id === entry.view.id)?.view.revision);
    }
    const undone = await h.reverse(applied.operationId);
    expect(h.store.entries(h.tableId).map(({ view }) => view.config.filter)).toEqual([filter, filter]);
    await h.reverse(undone.operationId);
    expect(h.store.entries(h.tableId).find(({ view }) => view.id === personal.id)?.view.config.filter).toEqual(
      pruned[1]?.view.config.filter
    );
  });

  it("preserves unrelated views and later sort changes while restoring the filter", async () => {
    const h = await setup();
    const common = (await h.a.listViews(h.tableId)).common;
    const untouchedConfig = {
      ...common.config,
      filter: { logic: "and" as const, conditions: [], groups: [{ logic: "or" as const, conditions: [] }] },
    };
    const untouched = await h.b.createView(h.tableId, { name: "Unaffected", config: untouchedConfig }, ctx());
    const filter = { logic: "and" as const, conditions: [{ columnId: h.columnId, op: "empty" }] };
    await h.a.saveView(
      h.tableId,
      common.id,
      { name: common.name, config: { ...common.config, filter }, expectedRevision: common.revision },
      ctx()
    );
    const conversions = buildConversions(h.core);
    const preview = await conversions.previewConversion(h.tableId, h.columnId, { target: { type: "integer" } });
    const applied = await conversions.applyConversion(h.tableId, h.columnId, { previewId: preview.previewId }, ctx());
    expect((await h.b.listViews(h.tableId)).personal[0]).toEqual(untouched);
    const changed = (await h.a.listViews(h.tableId)).common;
    const sort = [{ fieldId: h.columnId, direction: "desc" as const }];
    await h.a.saveView(
      h.tableId,
      changed.id,
      { name: "Renamed", config: { ...changed.config, sort }, expectedRevision: changed.revision },
      ctx()
    );
    await h.reverse(applied.operationId);
    expect((await h.a.listViews(h.tableId)).common).toMatchObject({ name: "Renamed", config: { filter, sort } });
    expect((await h.b.listViews(h.tableId)).personal[0]).toEqual(untouched);
  });

  it("rejects a changed affected filter without partially restoring schema or views", async () => {
    const h = await setup();
    const common = (await h.a.listViews(h.tableId)).common;
    const config = {
      ...common.config,
      filter: { logic: "and" as const, conditions: [{ columnId: h.columnId, op: "empty" }] },
    };
    await h.a.saveView(h.tableId, common.id, { name: common.name, config, expectedRevision: common.revision }, ctx());
    const conversions = buildConversions(h.core);
    const preview = await conversions.previewConversion(h.tableId, h.columnId, { target: { type: "integer" } });
    const applied = await conversions.applyConversion(h.tableId, h.columnId, { previewId: preview.previewId }, ctx());
    const changed = (await h.a.listViews(h.tableId)).common;
    await h.a.saveView(
      h.tableId,
      changed.id,
      {
        name: changed.name,
        config: { ...changed.config, filter: { logic: "or", conditions: [] } },
        expectedRevision: changed.revision,
      },
      ctx()
    );
    const before = h.store.entries(h.tableId);
    await expect(h.reverse(applied.operationId)).rejects.toMatchObject({ code: "conflict" });
    expect(h.store.entries(h.tableId)).toEqual(before);
    expect(h.core.tableOf(h.tableId).columns.find(({ id }) => id === h.columnId)?.type).toBe("integer");
  });

  it("repairs formula filters only when result type changes and restores them on undo", async () => {
    const h = await setup();
    const save = buildSaveFormula(h.core);
    const input = (type: "text" | "integer", value: string, columnId?: string) => ({
      columnId,
      name: "Formula",
      expr: { kind: "literal" as const, type, value },
      registryVersion: "registry-1",
      expectedSchemaRevision: h.core.tableOf(h.tableId).schemaRevision,
    });
    await save(h.tableId, input("text", "a"), ctx());
    const formula = h.core.tableOf(h.tableId).columns.find(({ name }) => name === "Formula")!;
    const common = (await h.a.listViews(h.tableId)).common;
    const filter = { logic: "and" as const, conditions: [{ columnId: formula.id, op: "empty" }] };
    await h.a.saveView(
      h.tableId,
      common.id,
      { name: common.name, config: { ...common.config, filter }, expectedRevision: common.revision },
      ctx()
    );
    await save(h.tableId, input("text", "b", formula.id), ctx());
    expect((await h.a.listViews(h.tableId)).common.config.filter).toEqual(filter);
    const changed = await save(h.tableId, input("integer", "1", formula.id), ctx());
    expect((await h.a.listViews(h.tableId)).common.config.filter.conditions).toEqual([]);
    await h.reverse(changed.operationId);
    expect((await h.a.listViews(h.tableId)).common.config.filter).toEqual(filter);
  });
});
