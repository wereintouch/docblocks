import { describe, expect, it, vi } from "vitest";

import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import { getViewStore } from "../src/memory-bridge/views";

const grants = { read: true, editData: false, saveCommonView: true, managePersonalViews: true };
const ctx = (operationId: string) => ({ operationId, issuedAt: "2026-01-01T00:00:00Z" });

function setup() {
  const core = buildCore();
  const tableId = createTable(core, { name: "Table" }, ctx("table")).result.id;
  const store = getViewStore(core);
  return { core, tableId, store, session: store.session({ ownerId: "demo", sessionId: "one", grants }) };
}

describe("memory view store repair support", () => {
  it("shares one store per core and isolates different cores", () => {
    const { core, store } = setup();
    expect(getViewStore(core)).toBe(store);
    expect(getViewStore(buildCore())).not.toBe(store);
  });

  it("rejects blank names and deletion of the common view without mutation", async () => {
    const { tableId, session } = setup();
    const before = await session.listViews(tableId);
    await expect(
      session.createView(tableId, { name: "  ", config: before.common.config }, ctx("create"))
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      session.saveView(
        tableId,
        before.common.id,
        {
          name: "",
          config: before.common.config,
          expectedRevision: before.common.revision,
        },
        ctx("save")
      )
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      session.deleteView(tableId, before.common.id, { expectedRevision: before.common.revision }, ctx("delete"))
    ).rejects.toMatchObject({ code: "validation" });
    expect(await session.listViews(tableId)).toEqual(before);
  });

  it("triggers reconnect only for active readable watches in the selected session", async () => {
    const { tableId, store, session } = setup();
    const first = vi.fn();
    const second = vi.fn();
    const handle = await session.subscribePersonal(tableId, { onInvalidate: vi.fn(), onReconnect: first });
    const other = store.session({ ownerId: "demo", sessionId: "two", grants });
    await other.subscribePersonal(tableId, { onInvalidate: vi.fn(), onReconnect: second });
    store.reconnect("one");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    handle.unsubscribe();
    store.reconnect("one");
    expect(first).toHaveBeenCalledTimes(1);
  });
});
