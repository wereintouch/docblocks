import { expect, it, vi } from "vitest";

import type { DatabaseBridge } from "../src/database/bridge";
import { projectedOperations } from "../src/database/use-database-table/projected-operations";
import { wireQuery } from "../src/database/use-database-table/view-over-schema";

it("preserves optional null placement in wire sorts", () => {
  expect(wireQuery({ sort: [{ columnId: "c", direction: "asc", nulls: "last" }] }).sort).toEqual([
    { fieldId: "c", direction: "asc", nulls: "last" },
  ]);
});

it("releases a private watch if the session dies before registration completes", async () => {
  let resolve!: (value: { unsubscribe: () => void }) => void;
  const unsubscribe = vi.fn();
  const subscribePersonal = vi.fn(() => new Promise<{ unsubscribe: () => void }>((done) => (resolve = done)));
  const views = {
    listViews: vi.fn(),
    createView: vi.fn(),
    saveView: vi.fn(),
    deleteView: vi.fn(),
    setLastView: vi.fn(),
    subscribePersonal,
  };
  const source = { extensions: { views } } as unknown as DatabaseBridge;
  const readiness = { confirmed: true, mounted: true, wait: async () => {}, settle: () => {} };
  let current = true;
  const bridge = projectedOperations(source, readiness, () => current);
  const pending = bridge.extensions!.views!.subscribePersonal("t", { onInvalidate: () => {}, onReconnect: () => {} });
  current = false;
  resolve({ unsubscribe });
  await expect(pending).rejects.toMatchObject({ code: "protocol_mismatch" });
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("closes an acknowledged private watch when its scope unmounts", async () => {
  const unsubscribe = vi.fn();
  const views = {
    listViews: vi.fn(),
    createView: vi.fn(),
    saveView: vi.fn(),
    deleteView: vi.fn(),
    setLastView: vi.fn(),
    subscribePersonal: vi.fn(async () => ({ unsubscribe })),
  };
  const source = { extensions: { views } } as unknown as DatabaseBridge;
  let wake!: () => void;
  const readiness = {
    confirmed: true,
    mounted: true,
    wait: () =>
      new Promise<void>((resolve) => {
        wake = resolve;
      }),
    settle: () => {},
  };
  const bridge = projectedOperations(source, readiness, () => true);
  const handle = await bridge.extensions!.views!.subscribePersonal("t", {
    onInvalidate: () => {},
    onReconnect: () => {},
  });
  readiness.mounted = false;
  readiness.confirmed = false;
  wake();
  await Promise.resolve();
  expect(unsubscribe).toHaveBeenCalledOnce();
  handle.unsubscribe();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
