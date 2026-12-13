// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { BridgeError, type SubscriptionObserver } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { EditorProvider } from "../src/editor-provider";
import { ctx, deferred, seed } from "./database-stream-recovery.helpers";

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const grants = { read: true, editData: false, saveCommonView: false, managePersonalViews: true };
const slots = (key: string) =>
  Array.from(document.querySelectorAll<HTMLSelectElement>(`[data-slot='docblocks/database-${key}']`));
async function setup() {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seed(bridge);
  const exact = await bridge.openProjection!(offer);
  const views = exact.extensions!.views!;
  const { common } = await views.listViews(tableId);
  const mine = await views.createView(
    tableId,
    {
      name: "Descending",
      config: { ...common.config, sort: [{ fieldId: nameColumnId, direction: "desc", nulls: "first" }] },
    },
    ctx()
  );
  await views.setLastView(tableId, mine.id, ctx());
  return { bridge, exact, views, common, mine, tableId, nameColumnId };
}
Element.prototype.hasPointerCapture = vi.fn(() => false);
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.scrollIntoView = vi.fn();
afterEach(cleanup);

it("stops a personal query on permission loss and retries from an unfiltered baseline", async () => {
  const { exact, tableId } = await setup();
  let observer: SubscriptionObserver | undefined;
  const subscribe = exact.subscribeTable;
  exact.subscribeTable = (id, args, current) => {
    observer = current;
    return subscribe(id, args, current);
  };
  const snapshot = vi.spyOn(exact, "snapshotTable");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await screen.findByText("Alice");
  fireEvent.change(slots("view-name")[0]!, { target: { value: "Unsaved" } });
  const before = snapshot.mock.calls.length;
  await act(async () => observer?.reset({ code: "permission_lost" }));
  expect(slots("view-select")).toHaveLength(0);
  expect(snapshot).toHaveBeenCalledTimes(before);
  fireEvent.click(slots("retry")[0]!);
  await screen.findByText("Alice");
  expect(snapshot.mock.calls[before]?.[1]?.sort).toBeUndefined();
  expect(slots("view-dirty")).toHaveLength(0);
  expect(slots("view-name")[0]?.value).toBe("Descending");
});

it.each([false, true])(
  "clears a rejected named predicate locally without touching legacy settings (edit: %s)",
  async (editData) => {
    const { exact, views, mine, tableId, nameColumnId } = await setup();
    const filter = {
      logic: "and" as const,
      conditions: [{ columnId: nameColumnId, op: "obsolete", value: "unknown" }],
    };
    await views.saveView(
      tableId,
      mine.id,
      { name: mine.name, expectedRevision: mine.revision, config: { ...mine.config, filter } },
      ctx()
    );
    const snapshot = exact.snapshotTable;
    const reject = vi.fn();
    exact.snapshotTable = async (id, query) => {
      if (query.filter?.conditions[0]?.op === "obsolete") {
        reject();
        throw new BridgeError("invalid_operator", "Retired");
      }
      return snapshot(id, query);
    };
    const change = vi.fn();
    render(
      <DatabaseTable
        bridge={exact}
        projection={offer}
        tableId={tableId}
        grants={{ ...grants, editData }}
        onViewChange={change}
      />
    );
    await waitFor(() => expect(slots("clear-filter")).toHaveLength(1));
    fireEvent.click(slots("clear-filter")[0]!);
    await screen.findByText("Alice");
    expect(slots("view-dirty")).toHaveLength(1);
    expect((await views.listViews(tableId)).personal[0]?.config.filter).toEqual(filter);
    expect(reject).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
  }
);

it("rechecks the personal selection before restoring a view on reconnect", async () => {
  const { exact, views, tableId, common } = await setup();
  const protocol = await exact.describeProtocol();
  let observer!: SubscriptionObserver;
  const subscribe = exact.subscribeTable;
  exact.subscribeTable = (id, args, current) => {
    observer = current;
    return subscribe(id, args, current);
  };
  const snapshot = vi.spyOn(exact, "snapshotTable");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await screen.findByText("Alice");
  fireEvent.change(slots("view-name")[0]!, { target: { value: "Sensitive draft" } });
  const ack = deferred();
  const list = vi.spyOn(views, "listViews").mockImplementation(async () => {
    await ack.gate;
    return { common, personal: [], lastPersonalOrCommonId: common.id };
  });
  snapshot.mockClear();
  act(() => observer.status("connecting"));
  act(() => observer.ready({ protocol, headSeq: 0, afterSeq: 0 }));
  await waitFor(() => expect(list).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(slots("grid")).toHaveLength(0);
  expect(slots("view-select")).toHaveLength(0);
  expect(snapshot.mock.calls.some(([, query]) => query.sort?.length)).toBe(false);
  await act(async () => ack.release());
  await screen.findByText("Alice");
  expect(slots("view-select")[0]?.textContent).toBe(common.name);
  expect(slots("view-dirty")).toHaveLength(0);
  expect(screen.queryByText("Descending")).toBeNull();
});

it("does not resurrect missing fields when copying a saved view", async () => {
  const { exact, views, mine, tableId } = await setup();
  await views.saveView(
    tableId,
    mine.id,
    {
      name: mine.name,
      expectedRevision: mine.revision,
      config: { ...mine.config, grid: { hiddenColumns: ["missing"] } },
    },
    ctx()
  );
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await screen.findByText("Alice");
  fireEvent.click(slots("view-copy")[0]!);
  fireEvent.submit(slots("view-copy-form")[0]!);
  await waitFor(async () => expect((await views.listViews(tableId)).personal).toHaveLength(2));
  expect((await views.listViews(tableId)).personal[1]?.config.grid.hiddenColumns).toEqual([]);
});

it("waits for the private watch before reading, keeps sort null placement and never writes legacy preferences", async () => {
  const { exact, views, mine, tableId, nameColumnId } = await setup();
  const ack = deferred();
  const watch = vi.spyOn(views, "subscribePersonal").mockImplementationOnce(async () => {
    await ack.gate;
    return { unsubscribe() {} };
  });
  const list = vi.spyOn(views, "listViews");
  const snapshot = vi.spyOn(exact, "snapshotTable");
  const onViewChange = vi.fn();
  render(
    <DatabaseTable
      bridge={exact}
      projection={offer}
      tableId={tableId}
      grants={grants}
      onViewChange={onViewChange}
      view={{ hiddenColumns: [nameColumnId] }}
    />
  );
  await waitFor(() => expect(watch).toHaveBeenCalledOnce());
  expect(list).not.toHaveBeenCalled();
  expect(slots("grid")).toHaveLength(0);
  await act(async () => ack.release());
  await screen.findByText("Alice");
  expect(slots("view-select")[0]?.textContent).toBe(mine.name);
  expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toEqual(mine.config.sort);
  expect(slots("add-column-trigger")).toHaveLength(0);
  expect(slots("add-row")).toHaveLength(0);
  fireEvent.click(slots("view-copy")[0]!);
  fireEvent.change(slots("view-copy-form")[0]!.querySelector("input")!, { target: { value: "New copy" } });
  fireEvent.submit(slots("view-copy-form")[0]!);
  await screen.findByText("New copy");
  const current = await views.listViews(tableId);
  expect(current.lastPersonalOrCommonId).toBe(current.personal[1]?.id);
  expect(onViewChange).not.toHaveBeenCalled();
});

it("keeps two embedded selections independent, refreshes sibling choices and never edits the article", async () => {
  const { bridge, views, common, mine, tableId } = await setup();
  const last = vi.spyOn(views, "setLastView");
  const doc = createDoc();
  const id = doc.insertBlock("database", { tableId });
  doc.insertBlock("database", { tableId });
  const before = doc.getBlock(id);
  render(
    <EditorProvider doc={doc} databaseBridge={bridge} databaseTableGrants={() => grants}>
      <Editor />
    </EditorProvider>
  );
  const selections = () => slots("view-select").map(({ textContent }) => textContent);
  await waitFor(() => expect(selections()).toEqual([common.name, common.name]));
  fireEvent.keyDown(slots("view-select")[0]!, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: mine.name }));
  await waitFor(() => expect(selections()).toEqual([mine.name, common.name]));
  fireEvent.change(slots("view-name")[0]!, { target: { value: "Renamed" } });
  fireEvent.click(slots("view-save")[0]!);
  await waitFor(() => expect(selections()).toEqual(["Renamed", common.name]));
  fireEvent.keyDown(slots("view-select")[1]!, { key: "ArrowDown" });
  expect(await screen.findByRole("option", { name: "Renamed" })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(last).not.toHaveBeenCalled();
  expect(doc.getBlock(id)).toEqual(before);
  expect(slots("add-column-trigger")).toHaveLength(0);
});

it("refreshes the common view from public invalidation without replacing a dirty sibling", async () => {
  const { exact, tableId } = await setup();
  const doc = createDoc();
  doc.insertBlock("database", { tableId });
  doc.insertBlock("database", { tableId });
  render(
    <EditorProvider
      doc={doc}
      databaseBridge={exact}
      databaseProjection={offer}
      databaseTableGrants={() => ({ ...grants, saveCommonView: true })}
    >
      <Editor />
    </EditorProvider>
  );
  await waitFor(() => expect(slots("view-name")).toHaveLength(2));
  fireEvent.change(slots("view-name")[1]!, { target: { value: "Local" } });
  fireEvent.change(slots("view-name")[0]!, { target: { value: "Remote" } });
  fireEvent.click(slots("view-save")[0]!);
  await waitFor(() => expect(slots("view-conflict")).toHaveLength(1));
  expect(slots("view-name").map(({ value }) => value)).toEqual(["Remote", "Local"]);
  fireEvent.click(slots("view-conflict")[0]!.querySelector("button")!);
  await waitFor(() => expect(slots("view-name").map(({ value }) => value)).toEqual(["Remote", "Remote"]));
});
