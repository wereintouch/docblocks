// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type {
  DatabaseBridge,
  DatabaseProjection,
  ProtocolDescriptor,
  SubscriptionObserver,
} from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { DatabaseSlashPicker } from "../src/editing/slash/DatabaseSlashPicker";
import { EditorProvider } from "../src/editor-provider";
import { deferred, flush, seed } from "./database-stream-recovery.helpers";
import { stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const wrong = { ...offer, scalarProfile: "other" } as unknown as DatabaseProjection;
const slots = (name: string) => document.querySelectorAll(`[data-slot="docblocks/database-${name}"]`);

async function expectFormulaMenus(count: number) {
  const triggers = slots("add-column-trigger");
  expect(triggers).toHaveLength(count);
  for (const trigger of triggers) {
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const formula = () => document.querySelector('[data-column-entry="formula"]');
    await waitFor(() => expect(formula()).not.toBeNull());
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(formula()).toBeNull());
  }
}

async function setup() {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(base);
  const doc = createDoc({ id: "direct-handle", createdAt: "2026-10-10T00:00:00.000Z" });
  for (let i = 0; i < 2; i++) doc.insertBlock("database", { tableId });
  const handle = await base.openProjection!(offer);
  const classic = await base.describeProtocol();
  const protocol = await handle.describeProtocol();
  const snapshot = vi.spyOn(handle, "snapshotTable");
  const observers: SubscriptionObserver[] = [];
  const unsubscribe = vi.fn();
  const subscribe = vi.spyOn(handle, "subscribeTable").mockImplementation((_, __, observer) => {
    observers.push(observer);
    return { unsubscribe };
  });
  const ready = (index: number, descriptor: ProtocolDescriptor = protocol) => {
    const afterSeq = subscribe.mock.calls[index]![1].afterSeq;
    observers[index]!.ready({ afterSeq, headSeq: afterSeq, protocol: descriptor });
  };
  const grants = { read: true, editData: true, saveCommonView: false, managePersonalViews: false };
  const grids = (bridge: DatabaseBridge, projection?: DatabaseProjection) => (
    <>
      <DatabaseTable grants={grants} tableId={tableId} bridge={bridge} projection={projection} />
      <EditorProvider
        databaseTableGrants={() => grants}
        doc={doc}
        databaseBridge={bridge}
        databaseProjection={projection}
        mode="edit"
      >
        <Editor />
      </EditorProvider>
    </>
  );
  return { handle, tableId, doc, grids, snapshot, subscribe, observers, unsubscribe, ready, protocol, classic };
}

it("uses one already negotiated handle for standalone and two embedded sessions, each gated by its own ready", async () => {
  const { handle, tableId, grids, snapshot, subscribe, observers, unsubscribe, ready, classic } = await setup();
  const view = render(grids(handle, offer));
  await waitFor(() => expect(observers).toHaveLength(3));
  const { page } = await snapshot.mock.results[0]!.value;
  expect(snapshot).toHaveBeenCalledTimes(3);
  for (const [id, input] of subscribe.mock.calls) {
    expect(id).toBe(tableId);
    expect(input).toEqual({ afterSeq: page.asOfSeq });
  }
  expect(slots("grid")).toHaveLength(0);
  act(() => ready(1));
  expect(slots("grid")).toHaveLength(1);
  act(() => {
    ready(0);
    ready(2);
  });
  expect(view.getAllByText("Alice")).toHaveLength(3);
  await expectFormulaMenus(3);
  view.rerender(grids(handle, { ...offer }));
  await flush();
  expect(subscribe).toHaveBeenCalledTimes(3);
  act(() => observers[1]!.status("connecting"));
  expect(slots("grid")).toHaveLength(2);
  act(() => ready(1, classic));
  expect(slots("broken")).toHaveLength(1);
  await expectFormulaMenus(2);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(3);
});

it.each(["unexpected", "missing", "wrong", "unsupported"])(
  "rejects a %s projection before any grid snapshot",
  async (mode) => {
    const { handle, grids, snapshot, subscribe, classic, protocol } = await setup();
    if (mode === "missing") Object.assign(handle, { describeProtocol: async () => classic });
    if (mode === "wrong" || mode === "unsupported")
      Object.assign(handle, { describeProtocol: async () => ({ ...protocol, projection: wrong }) });
    render(grids(handle, mode === "unexpected" ? undefined : mode === "unsupported" ? wrong : offer));
    await waitFor(() => expect(slots("broken")).toHaveLength(3));
    expect(snapshot).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  }
);

it("rejects missing and wrong first ready echoes without exposing the pending snapshots", async () => {
  const { handle, grids, observers, ready, classic, protocol, unsubscribe } = await setup();
  render(grids(handle, offer));
  await waitFor(() => expect(observers).toHaveLength(3));
  act(() => {
    ready(0, classic);
    ready(1, { ...protocol, projection: wrong });
    ready(2, classic);
  });
  expect(slots("broken")).toHaveLength(3);
  await expectFormulaMenus(0);
  expect(unsubscribe).toHaveBeenCalledTimes(3);
});

it("does not reopen an explicit handle or let a previous automatic negotiation replace it", async () => {
  const { handle, grids, observers, ready, unsubscribe } = await setup();
  const pending = deferred();
  const openProjection = vi.fn(async () => {
    await pending.gate;
    return handle;
  });
  const bridge = { ...handle, openProjection };
  const view = render(grids(bridge));
  expect(openProjection).toHaveBeenCalledTimes(3);
  view.rerender(grids(bridge, offer));
  await waitFor(() => expect(observers).toHaveLength(3));
  act(() => {
    ready(0);
    ready(1);
    ready(2);
  });
  pending.release();
  await flush();
  expect(slots("grid")).toHaveLength(3);
  expect(openProjection).toHaveBeenCalledTimes(3);
  view.rerender(grids(bridge, wrong));
  expect(slots("grid")).toHaveLength(0);
  await waitFor(() => expect(slots("broken")).toHaveLength(3));
  expect(unsubscribe).toHaveBeenCalledTimes(3);
  expect(openProjection).toHaveBeenCalledTimes(3);
});

it("keeps search focus when an open picker switches from a projected handle to a classic bridge", async () => {
  const { handle, doc } = await setup();
  const picker = (bridge: DatabaseBridge, projection?: DatabaseProjection) => (
    <EditorProvider doc={doc} databaseBridge={bridge} databaseProjection={projection}>
      <DatabaseSlashPicker onCommit={vi.fn()} onCancel={vi.fn()} />
    </EditorProvider>
  );
  const search = () => document.querySelector<HTMLInputElement>('[data-slot="docblocks/slash-database-search"]')!;
  const view = render(picker(handle, offer));
  search().focus();
  view.rerender(picker(createMemoryDatabaseBridge()));
  await flush();
  expect(document.activeElement === search()).toBe(true);
});

it("inherits the offer with the bridge, but not when a nested provider replaces the bridge", async () => {
  const { handle, doc } = await setup();
  const other = createMemoryDatabaseBridge();
  await seed(other);
  const list = vi.spyOn(handle, "listTables");
  const otherList = vi.spyOn(other, "listTables");
  const child = (id: string) => createDoc({ id, createdAt: "2026-10-10T00:00:00.000Z" });
  const picker = <DatabaseSlashPicker onCommit={vi.fn()} onCancel={vi.fn()} />;
  render(
    <EditorProvider doc={doc} databaseBridge={handle} databaseProjection={offer}>
      <EditorProvider doc={child("inherited")}>{picker}</EditorProvider>
      <EditorProvider doc={child("replaced")} databaseBridge={other}>
        {picker}
      </EditorProvider>
    </EditorProvider>
  );
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  expect(otherList).toHaveBeenCalledTimes(1);
});
