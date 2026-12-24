// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { NamedViewConfig, ViewsExtension } from "../src/database/bridge";
import { useNamedViews } from "../src/database/views/use-named-views";

const config: NamedViewConfig = {
  kind: "grid",
  filter: { logic: "and", conditions: [] },
  sort: [],
  grid: {},
  board: { groupColumnId: null, titleColumnId: null, fieldIds: [], laneOrder: [], hiddenLanes: [] },
};
const common = { id: "common", scope: "common" as const, name: "Common", revision: "1", config };
const personal = { ...common, id: "mine", scope: "personal" as const };
const grants = { read: true, editData: false, saveCommonView: true, managePersonalViews: true };
afterEach(cleanup);

function bridge(): ViewsExtension {
  return {
    subscribePersonal: vi.fn(async () => ({ unsubscribe() {} })),
    listViews: vi.fn(async () => ({ common, personal: [personal], lastPersonalOrCommonId: "common" })),
    createView: vi.fn(async () => personal),
    saveView: vi.fn(),
    deleteView: vi.fn(async () => ({ ok: true })),
    setLastView: vi.fn(async () => ({ ok: true })),
  } as unknown as ViewsExtension;
}

it("persists copied selection and refreshes only same-channel siblings", async () => {
  const views = bridge();
  const channel = {};
  const one = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: false, version: 0, channel }));
  const two = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: false, version: 0, channel }));
  const other = renderHook(() =>
    useNamedViews({ tableId: "other", views, grants, embedded: false, version: 0, channel })
  );
  await waitFor(() => expect(other.result.current.draft).toBeDefined());
  const before = vi.mocked(views.listViews).mock.calls.length;
  await act(async () => {
    await one.result.current.copy("Mine");
  });
  expect(views.setLastView).toHaveBeenCalledWith("t", "mine", expect.anything());
  await waitFor(() => expect(vi.mocked(views.listViews).mock.calls.length).toBeGreaterThanOrEqual(before + 2));
  expect(two.result.current.draft).toBeDefined();
});

it("does not keep a personal view that disappears immediately after save", async () => {
  const views = bridge();
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: true, version: 0 }));
  await waitFor(() => expect(result.current.draft).toBeDefined());
  await act(() => result.current.select("mine"));
  act(() => result.current.rename("Local"));
  vi.mocked(views.saveView).mockResolvedValue({ ...personal, name: "Local", revision: "2" });
  vi.mocked(views.listViews).mockResolvedValue({ common, personal: [], lastPersonalOrCommonId: common.id });
  await act(async () => {
    await result.current.save();
  });
  expect(result.current.draft?.id).toBe(common.id);
});

it("retries a failed initial watch and retains draft through temporary views loss", async () => {
  const views = bridge();
  vi.mocked(views.subscribePersonal).mockRejectedValueOnce(new Error("offline"));
  const { result, rerender } = renderHook(
    ({ extension }) => useNamedViews({ tableId: "t", views: extension, grants, embedded: true, version: 0 }),
    { initialProps: { extension: views as ViewsExtension | undefined } }
  );
  await waitFor(() => expect(result.current.error).toBeDefined());
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.draft).toBeDefined());
  act(() => result.current.rename("Local"));
  rerender({ extension: undefined });
  rerender({ extension: bridge() });
  await waitFor(() => expect(result.current.draft?.name).toBe("Local"));
  expect(result.current.readDraft()?.name).toBe("Local");
});

it("retries a failed initial list on reload", async () => {
  const views = bridge();
  vi.mocked(views.listViews).mockRejectedValueOnce(new Error("offline"));
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: true, version: 0 }));
  await waitFor(() => expect(result.current.error).toBeDefined());
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.draft?.id).toBe("common"));
});

it("retains a dirty draft on a compare-and-swap conflict", async () => {
  const views = bridge();
  vi.mocked(views.saveView).mockRejectedValue({ code: "conflict", message: "stale" });
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: true, version: 0 }));
  await waitFor(() => expect(result.current.draft).toBeDefined());
  act(() => result.current.rename("Local"));
  await act(async () => {
    expect(await result.current.save()).toBe(false);
  });
  expect(result.current.dirty).toBe(true);
  expect(result.current.conflict).toBe(true);
  expect(result.current.readDraft()?.name).toBe("Local");
});

it("retains edits made while an older list request is pending", async () => {
  const views = bridge();
  let finish: ((value: Awaited<ReturnType<ViewsExtension["listViews"]>>) => void) | undefined;
  const pending = new Promise<Awaited<ReturnType<ViewsExtension["listViews"]>>>((resolve) => {
    finish = resolve;
  });
  const { result } = renderHook(
    ({ version }) => useNamedViews({ tableId: "t", views, grants, embedded: true, version }),
    { initialProps: { version: 0 } }
  );
  await waitFor(() => expect(result.current.draft).toBeDefined());
  vi.mocked(views.listViews).mockReturnValueOnce(pending);
  act(() => result.current.reload());
  act(() => result.current.rename("Local"));
  await act(async () => {
    finish?.({ common, personal: [personal], lastPersonalOrCommonId: "common" });
  });
  expect(result.current.readDraft()?.name).toBe("Local");
  expect(result.current.dirty).toBe(true);
});

it("persists common selection after deleting a personal view", async () => {
  const views = bridge();
  vi.mocked(views.listViews).mockResolvedValue({ common, personal: [personal], lastPersonalOrCommonId: "mine" });
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: false, version: 0 }));
  await waitFor(() => expect(result.current.draft?.id).toBe("mine"));
  await act(async () => {
    expect(await result.current.remove()).toBe(true);
  });
  expect(views.setLastView).toHaveBeenCalledWith("t", "common", expect.anything());
  expect(result.current.draft?.id).toBe("common");
});

it("exposes the latest draft synchronously and clears it on a scope change", async () => {
  const views = bridge();
  const channel = {};
  const { result, rerender } = renderHook(
    ({ tableId, scope }) => useNamedViews({ tableId, views, grants, embedded: true, version: 0, channel: scope }),
    { initialProps: { tableId: "t", scope: channel } }
  );
  await waitFor(() => expect(result.current.draft).toBeDefined());
  act(() => {
    result.current.patch({ grid: { columnOrder: ["a"] } });
    expect(result.current.readDraft()?.config.grid.columnOrder).toEqual(["a"]);
    result.current.rename("Local");
  });
  rerender({ tableId: "other", scope: channel });
  await waitFor(() => expect(result.current.draft?.name).toBe("Common"));
  expect(result.current.dirty).toBe(false);
});
