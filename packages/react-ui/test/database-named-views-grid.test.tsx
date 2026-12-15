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

it("offers only common and block views and restores the block's own hidden columns", async () => {
  const { exact, views, common, tableId, nameColumnId } = await setup();
  const last = vi.spyOn(views, "setLastView");
  const doc = createDoc();
  const id = doc.insertBlock("database", { tableId, hiddenColumns: [nameColumnId] });
  doc.insertBlock("database", { tableId });
  render(
    <EditorProvider doc={doc} databaseBridge={exact} databaseProjection={offer} databaseTableGrants={() => grants}>
      <Editor />
    </EditorProvider>
  );
  const selections = () => slots("view-select").map(({ textContent }) => textContent);
  await waitFor(() => expect(selections()).toEqual([common.name, common.name]));
  fireEvent.keyDown(slots("view-select")[0]!, { key: "ArrowDown" });
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.click(screen.getByRole("option", { name: "Block view" }));
  await waitFor(() => expect(selections()).toEqual(["Block view", common.name]));
  expect(slots("filter")).toHaveLength(1);
  expect(slots("view-copy")).toHaveLength(0);
  expect(screen.getAllByText("Alice")).toHaveLength(1);
  expect(last).not.toHaveBeenCalled();
  expect(doc.getBlock(id)).toMatchObject({ attrs: { viewSource: "block", hiddenColumns: [nameColumnId] } });
  expect(slots("add-column-trigger")).toHaveLength(0);
});

it("keeps tall rows local to the block across view switches", async () => {
  const { exact, tableId, common } = await setup();
  const doc = createDoc();
  doc.insertBlock("database", { tableId, viewSource: "block", rowHeight: "medium" });
  render(
    <EditorProvider doc={doc} databaseBridge={exact} databaseProjection={offer} databaseTableGrants={() => grants}>
      <Editor />
    </EditorProvider>
  );
  await screen.findByText("Alice");
  const display = () => slots("cell-display")[0]?.className;
  expect(display()).toContain("line-clamp-2");
  for (const [name, style, height] of [
    [common.name, "truncate", "var(--docblocks-database-row-height)"],
    ["Block view", "line-clamp-2", "59px"],
  ] as const) {
    fireEvent.keyDown(slots("view-select")[0]!, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name }));
    await waitFor(() => expect(display()).toContain(style));
    await waitFor(() => expect(slots("table")[0]?.style.gridAutoRows).toBe(height));
  }
});

it("can leave a rejected common filter without clearing the block's own filter", async () => {
  const { exact, tableId, nameColumnId, common, views } = await setup();
  const stale = { logic: "and" as const, conditions: [{ columnId: nameColumnId, op: "obsolete", value: "unknown" }] };
  await views.saveView(
    tableId,
    common.id,
    { name: common.name, expectedRevision: common.revision, config: { ...common.config, filter: stale } },
    ctx()
  );
  const snapshot = exact.snapshotTable;
  exact.snapshotTable = async (id, query) => {
    if (query.filter?.conditions[0]?.op === "obsolete") throw new BridgeError("invalid_operator", "Retired");
    return snapshot(id, query);
  };
  const doc = createDoc();
  const filter = { logic: "and" as const, conditions: [{ columnId: nameColumnId, op: "is", value: "Alice" }] };
  const id = doc.insertBlock("database", { tableId, filter });
  render(
    <EditorProvider doc={doc} databaseBridge={exact} databaseProjection={offer} databaseTableGrants={() => grants}>
      <Editor />
    </EditorProvider>
  );
  await waitFor(() => expect(slots("broken")).toHaveLength(1));
  expect(slots("clear-filter")).toHaveLength(0);
  fireEvent.keyDown(slots("view-select")[0]!, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: "Block view" }));
  await screen.findByText("Alice");
  await waitFor(() => expect(screen.queryByText("Bob")).toBeNull());
  expect(doc.getBlock(id)).toMatchObject({ attrs: { viewSource: "block", filter } });
  expect((await views.listViews(tableId)).common.config.filter).toEqual(stale);
});

it("refreshes the common view from public invalidation without replacing a dirty sibling", async () => {
  const { exact, tableId, views, common } = await setup();
  await views.setLastView(tableId, common.id, ctx());
  const props = { bridge: exact, tableId, projection: offer, grants: { ...grants, saveCommonView: true } };
  render(
    <>
      <DatabaseTable {...props} />
      <DatabaseTable {...props} />
    </>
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
