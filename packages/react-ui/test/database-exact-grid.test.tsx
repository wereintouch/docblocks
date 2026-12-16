// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, ProtocolDescriptor, SubscriptionObserver } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { useDatabaseTableSession } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import { deferred, flush, invalidateOf, seed } from "./database-stream-recovery.helpers";
import { cellOf, stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);
const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const value = "9007199254740993";
const broken = () => document.querySelector('[data-slot="docblocks/database-broken"]');

async function setup() {
  const base = createMemoryDatabaseBridge();
  const { tableId, nameColumnId: id } = await seed(base);
  const classic = await base.describeProtocol();
  const protocol = { ...classic, projection: offer };
  const snapshot = await base.snapshotTable(tableId, {});
  const seq = snapshot.page.asOfSeq;
  snapshot.columns[0]!.type = "integer";
  snapshot.page.rows[0]!.cells[id] = value;
  snapshot.page.rows[1]!.cells[id] = "2";
  snapshot.page.semantics.operatorsByColumnType.integer = [{ id: "one of", valueKind: "list" }];
  const observers: SubscriptionObserver[] = [];
  const unsubscribe = vi.fn();
  const projected = {
    ...base,
    describeProtocol: vi.fn(async () => protocol),
    describeTable: vi.fn(async () => snapshot),
    snapshotTable: vi.fn(async () => snapshot),
    subscribeTable: vi.fn<DatabaseBridge["subscribeTable"]>((_, __, observer) => {
      observers.push(observer);
      return { unsubscribe };
    }),
    listTables: vi.fn(async () => []),
    batchRows: vi.fn(base.batchRows.bind(base)),
  };
  const bridge = {
    ...base,
    describeProtocol: vi.fn(base.describeProtocol),
    openProjection: vi.fn(async () => projected),
  };
  const ready = (descriptor: ProtocolDescriptor = protocol, index = observers.length - 1) =>
    observers[index]!.ready({ afterSeq: seq, headSeq: seq, protocol: descriptor });
  const subscribed = async (count = 1) => waitFor(() => expect(observers).toHaveLength(count));
  return { bridge, projected, tableId, id, seq, ready, subscribed, classic, observers, unsubscribe, snapshot };
}

it.each(["standalone", "embed"])(
  "holds the %s grid and its catalog until the subscription confirms the offer",
  async (surface) => {
    const { bridge, projected, tableId, id, ready, subscribed, seq } = await setup();
    const doc = createDoc({ id: "exact", createdAt: "2026-10-10T00:00:00.000Z" });
    const filter = { logic: "and" as const, conditions: [{ columnId: id, op: "is" as const, value }] };
    doc.insertBlock("database", { tableId, filter });
    render(
      surface === "standalone" ? (
        <DatabaseTable bridge={bridge} tableId={tableId} view={{ filter }} />
      ) : (
        <EditorProvider doc={doc} databaseBridge={bridge} mode="edit">
          <Editor />
        </EditorProvider>
      )
    );
    await flush();
    expect(bridge.openProjection).toHaveBeenCalledExactlyOnceWith(offer);
    await subscribed();
    expect(bridge.describeProtocol).not.toHaveBeenCalled();
    expect(projected.snapshotTable).toHaveBeenCalledWith(tableId, expect.objectContaining({ filter }));
    expect(projected.subscribeTable).toHaveBeenCalledWith(tableId, { afterSeq: seq }, expect.anything());
    expect(projected.listTables).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(value);
    act(() => ready());
    await waitFor(() => expect(cellOf(id)?.textContent).toBe(value));
    expect(projected.listTables).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(cellOf(id), { button: 0 });
    fireEvent.pointerUp(window);
    const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
    table.focus();
    fireEvent.paste(table, {
      clipboardData: { getData: (type: string) => (type === "text/plain" ? "9007199254740995" : "") },
    });
    await waitFor(() =>
      expect(projected.batchRows).toHaveBeenCalledWith(
        tableId,
        { ops: [expect.objectContaining({ cells: { [id]: "9007199254740995" } })] },
        expect.anything()
      )
    );
  }
);

it.each(["reject", "original", "descriptor"])("fails closed on %s and allows explicit retry", async (mode) => {
  const { bridge, projected, tableId, classic } = await setup();
  if (mode === "reject") bridge.openProjection.mockRejectedValueOnce(new Error("internal"));
  if (mode === "original") bridge.openProjection.mockResolvedValueOnce(bridge as unknown as typeof projected);
  if (mode === "descriptor")
    projected.describeProtocol.mockResolvedValueOnce(classic as Awaited<ReturnType<typeof projected.describeProtocol>>);
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await waitFor(() => expect(broken()).not.toBeNull());
  expect(bridge.describeProtocol).not.toHaveBeenCalled();
  expect(projected.snapshotTable).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("internal");
  fireEvent.click(document.querySelector('[data-slot="docblocks/database-retry"]')!);
  await waitFor(() => expect(projected.snapshotTable).toHaveBeenCalledTimes(1));
});

it.each(["early", "bad echo", "invalid horizon", "error"])(
  "closes a synchronous subscription on %s, ignoring late frames",
  async (mode) => {
    const { bridge, projected, tableId, seq, classic, observers, unsubscribe, ready } = await setup();
    projected.subscribeTable.mockImplementationOnce((_, __, observer) => {
      observers.push(observer);
      if (mode === "early") observer.event(invalidateOf(tableId, seq + 1, seq));
      if (mode === "bad echo") ready(classic);
      if (mode === "invalid horizon") ready({ ...classic, projection: offer, retryHorizonSeconds: 0 });
      if (mode === "error") observer.error(new BridgeError("protocol_mismatch", "Mismatch"));
      return { unsubscribe };
    });
    render(<DatabaseTable bridge={bridge} tableId={tableId} />);
    await waitFor(() => expect(broken()).not.toBeNull());
    act(() => ready());
    await flush();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(projected.snapshotTable).toHaveBeenCalledTimes(1);
    expect(projected.listTables).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(value);
  }
);

it("rejects an invalid retry horizon on reconnect", async () => {
  const { bridge, tableId, ready, subscribed, classic, observers, unsubscribe } = await setup();
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await subscribed();
  act(() => ready());
  act(() => observers[0]!.status("connecting"));
  act(() => ready({ ...classic, projection: offer, retryHorizonSeconds: NaN }));
  expect(broken()).not.toBeNull();
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toContain(value);
});

it("rechecks replay, reset and reconnect on the same handle and rejects a classic reconnect", async () => {
  const { bridge, projected, tableId, id, ready, subscribed, observers, unsubscribe, classic, seq } = await setup();
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await subscribed();
  act(() => ready());
  act(() => observers[0]!.event(invalidateOf(tableId, seq + 1, seq)));
  await waitFor(() => expect(projected.snapshotTable).toHaveBeenCalledTimes(2));
  act(() => observers[0]!.reset({ code: "gap_detected" }));
  await subscribed(2);
  act(() => ready(classic, 0));
  expect(broken()).toBeNull();
  expect(document.body.textContent).not.toContain(value);
  act(() => ready());
  expect(cellOf(id)?.textContent).toBe(value);
  act(() => observers[1]!.status("connecting"));
  expect(document.body.textContent).not.toContain(value);
  act(() => ready());
  await waitFor(() => expect(cellOf(id)?.textContent).toBe(value));
  act(() => observers[1]!.status("connecting"));
  act(() => ready(classic));
  expect(broken()).not.toBeNull();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(bridge.openProjection).toHaveBeenCalledTimes(1);
  expect(projected.describeProtocol).toHaveBeenCalledTimes(2);
});

it.each([true, false])("offers retry when the subscription closes without an error (ready: %s)", async (confirmed) => {
  const { bridge, tableId, subscribed, observers, ready, unsubscribe } = await setup();
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await subscribed();
  if (confirmed) act(() => ready());
  act(() => observers[0]!.status("closed"));
  expect(broken()).not.toBeNull();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("shows a retry after a failed registration even if the bridge never sends ready", async () => {
  const { bridge, tableId, subscribed, observers, unsubscribe } = await setup();
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await subscribed();
  act(() => {
    observers[0]!.error(new BridgeError("limit_exceeded", "Registration limit"));
    observers[0]!.status("closed");
  });
  expect(broken()).not.toBeNull();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("adapts stored classic operands by schema, without writing the view or changing text", async () => {
  const { bridge, projected, tableId, id, subscribed, ready } = await setup();
  const filter = {
    logic: "or" as const,
    conditions: [{ columnId: id, op: "is", value: 42 }],
    groups: [{ logic: "and" as const, conditions: [{ columnId: id, op: "one of", value: [1, 2] }] }],
  };
  const changed = vi.fn();
  render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ filter }} onViewChange={changed} />);
  await subscribed();
  act(() => ready());
  expect(projected.snapshotTable).toHaveBeenCalledWith(
    tableId,
    expect.objectContaining({
      filter: {
        logic: "or",
        conditions: [{ columnId: id, op: "is", value: "42" }],
        groups: [{ logic: "and", conditions: [{ columnId: id, op: "one of", value: ["1", "2"] }] }],
      },
    })
  );
  expect(changed).not.toHaveBeenCalled();
});

it("does not report a committed delete as failed during a filter re-registration", async () => {
  const { projected, tableId, id, subscribed, ready } = await setup();
  const { gate, release } = deferred();
  const remove = projected.deleteColumn.bind(projected);
  projected.deleteColumn = async (...args) => {
    const result = await remove(...args);
    await gate;
    return result;
  };
  const { result, rerender } = renderHook(
    (active: boolean) =>
      useDatabaseTableSession(
        projected,
        tableId,
        active ? { logic: "and", conditions: [{ columnId: id, op: "is", value }] } : undefined,
        undefined,
        offer
      ),
    { initialProps: true }
  );
  await subscribed();
  act(() => ready());
  const deleted = result.current.data.deleteColumn(id).then(
    () => "done",
    () => "failed"
  );
  rerender(false);
  await subscribed(2);
  release();
  await flush();
  act(() => ready());
  await act(async () => {
    expect(await deleted).toBe("done");
  });
  expect(result.current.data.canUndo).toBe(true);
  expect(result.current.data.table?.columns[0]?.exactOperators).toEqual([{ id: "one of", valueKind: "list" }]);
});

it("does not expose a repaired view before the new subscription confirms the projection", async () => {
  const { projected, tableId, subscribed, ready } = await setup();
  const { result, rerender } = renderHook(
    (active: boolean) =>
      useDatabaseTableSession(
        projected,
        tableId,
        active ? { logic: "and", conditions: [{ columnId: "missing", op: "is", value }] } : undefined,
        undefined,
        offer
      ),
    { initialProps: false }
  );
  await subscribed();
  act(() => ready());
  projected.snapshotTable.mockRejectedValueOnce(new BridgeError("invalid_column", "Unknown field"));
  rerender(true);
  await subscribed(2);
  expect(result.current.data.normalizedView).toBeUndefined();
  act(() => ready());
  expect(result.current.data.normalizedView).toBeDefined();
});

it("ignores a late handle from an earlier table", async () => {
  const { bridge, projected, tableId, subscribed } = await setup();
  const { gate, release } = deferred();
  bridge.openProjection.mockImplementationOnce(async () => {
    await gate;
    return projected;
  });
  const view = render(<DatabaseTable bridge={bridge} tableId="old" />);
  view.rerender(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await subscribed();
  release();
  await flush();
  expect(projected.describeProtocol).toHaveBeenCalledTimes(1);
});
