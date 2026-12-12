import { describe, expect, it, vi } from "vitest";

import { getOperationStatus, subscribeTable } from "../src/memory-bridge/bridge-subscribe";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import { buildViewStore } from "../src/memory-bridge/views";

const grants = { read: true, editData: false, saveCommonView: false, managePersonalViews: true };
const ctx = (operationId: string) => ({ operationId, issuedAt: "2026-01-01T00:00:00Z" });

function setup() {
  const core = buildCore();
  const tableId = createTable(core, { name: "Table" }, ctx("table")).result.id;
  const store = buildViewStore(core);
  return { core, tableId, store };
}

describe("memory named views", () => {
  it("isolates private notifications and operation status, and replays private writes", async () => {
    const { core, tableId, store } = setup();
    const a = store.session({ ownerId: "a", sessionId: "a1", grants });
    const b = store.session({ ownerId: "a", sessionId: "a2", grants });
    const c = store.session({ ownerId: "b", sessionId: "b1", grants });
    const self = vi.fn(),
      other = vi.fn(),
      stranger = vi.fn();
    await a.subscribePersonal(tableId, { onInvalidate: self, onReconnect: vi.fn() });
    await b.subscribePersonal(tableId, { onInvalidate: other, onReconnect: vi.fn() });
    await c.subscribePersonal(tableId, { onInvalidate: stranger, onReconnect: vi.fn() });
    const common = (await a.listViews(tableId)).common;
    const input = { name: "Private", config: common.config };
    const created = await a.createView(tableId, input, ctx("private"));
    expect(await a.createView(tableId, input, ctx("private"))).toEqual(created);
    expect(other).toHaveBeenCalledTimes(1);
    expect(self).not.toHaveBeenCalled();
    expect(stranger).not.toHaveBeenCalled();
    expect((await c.listViews(tableId)).personal).toEqual([]);
    await expect(getOperationStatus(core, "private")).rejects.toMatchObject({ code: "operation_unknown" });
  });

  it("replaces stored views synchronously and falls back after deleting a selected view", async () => {
    const { tableId, store } = setup();
    const a = store.session({ ownerId: "a", sessionId: "a1", grants });
    const common = (await a.listViews(tableId)).common;
    const created = await a.createView(tableId, { name: "Private", config: common.config }, ctx("create"));
    store.replace(tableId, { ...created, name: "Repaired" });
    expect(store.entries(tableId).find((entry) => entry.ownerId === "a")?.view.name).toBe("Repaired");
    await a.setLastView(tableId, created.id, ctx("select"));
    expect((await a.listViews(tableId)).lastPersonalOrCommonId).toBe(created.id);
    await a.deleteView(tableId, created.id, { expectedRevision: created.revision }, ctx("delete"));
    expect((await a.listViews(tableId)).lastPersonalOrCommonId).toBe(common.id);
  });

  it("migrates legacy preferences once for an owner across sessions", async () => {
    const { tableId, store } = setup();
    const options = {
      ownerId: "a",
      sessionId: "a1",
      grants,
      legacyPreferences: { sort: [{ fieldId: "field", direction: "desc" as const }] },
    };
    const first = store.session(options);
    const second = store.session({ ...options, sessionId: "a2" });
    const list = await first.listViews(tableId);
    expect(list.personal).toHaveLength(1);
    expect(list.personal[0]?.config.sort).toEqual(options.legacyPreferences.sort);
    expect((await second.listViews(tableId)).personal).toEqual(list.personal);
  });

  it("replays deleted personal views and preserves nested filters", async () => {
    const { tableId, store } = setup();
    const a = store.session({ ownerId: "a", sessionId: "a1", grants });
    const other = store.session({ ownerId: "b", sessionId: "b1", grants });
    const config = (await a.listViews(tableId)).common.config;
    config.filter = { logic: "or", conditions: [], groups: [{ logic: "and", conditions: [] }] };
    const created = await a.createView(tableId, { name: "Private", config }, ctx("create"));
    expect((await a.listViews(tableId)).personal[0]?.config.filter).toEqual(config.filter);
    await expect(
      other.deleteView(tableId, created.id, { expectedRevision: created.revision }, ctx("foreign"))
    ).rejects.toMatchObject({ code: "not_found" });
    const input = { expectedRevision: created.revision };
    expect(await a.deleteView(tableId, created.id, input, ctx("delete"))).toEqual({ id: created.id });
    expect(await a.deleteView(tableId, created.id, input, ctx("delete"))).toEqual({ id: created.id });
  });

  it("enforces CAS and publishes a single common invalidation without a receipt", async () => {
    const { core, tableId, store } = setup();
    const editor = store.session({ ownerId: "a", sessionId: "a", grants: { ...grants, saveCommonView: true } });
    const viewer = store.session({ ownerId: "b", sessionId: "b", grants });
    const common = (await editor.listViews(tableId)).common;
    const events = vi.fn();
    subscribeTable(
      core,
      tableId,
      { afterSeq: core.tableOf(tableId).headSeq },
      {
        event: events,
        status: vi.fn(),
        ready: vi.fn(),
        reset: vi.fn(),
        error: vi.fn(),
      }
    );
    const input = { name: "Updated", config: common.config, expectedRevision: common.revision };
    await expect(viewer.saveView(tableId, common.id, input, ctx("denied"))).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      editor.saveView(tableId, common.id, input, { ...ctx("mismatch"), expectedRevision: "other" })
    ).rejects.toMatchObject({ code: "validation", details: { reason: "revision_mismatch" } });
    const saved = await editor.saveView(tableId, common.id, input, ctx("common"));
    expect(await editor.saveView(tableId, common.id, input, ctx("common"))).toEqual(saved);
    await expect(editor.saveView(tableId, common.id, input, ctx("stale"))).rejects.toMatchObject({ code: "conflict" });
    expect(events).toHaveBeenCalledTimes(1);
    expect(events.mock.calls[0]?.[0]).toMatchObject({ kind: "invalidate", receipt: null, events: [] });
  });
});
