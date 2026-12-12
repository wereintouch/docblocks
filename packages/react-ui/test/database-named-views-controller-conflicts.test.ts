// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { NamedViewConfig, PersonalViewObserver, ViewsExtension } from "../src/database/bridge";
import { useNamedViews } from "../src/database/views/use-named-views";

const config: NamedViewConfig = {
  kind: "grid",
  filter: { logic: "and", conditions: [] },
  sort: [],
  grid: {},
  board: { groupColumnId: null, titleColumnId: null, fieldIds: [], laneOrder: [], hiddenLanes: [] },
};
const common = { id: "common", scope: "common" as const, name: "Common", revision: "1", config };
const grants = { read: true, editData: false, saveCommonView: true, managePersonalViews: true };
afterEach(cleanup);

it("retains a stale readable draft until discard", async () => {
  let observer: PersonalViewObserver | undefined;
  let current = common;
  const views: ViewsExtension = {
    subscribePersonal: vi.fn(async (_id, value) => {
      observer = value;
      return { unsubscribe() {} };
    }),
    listViews: vi.fn(async () => ({ common: current, personal: [], lastPersonalOrCommonId: "common" })),
    createView: vi.fn(),
    saveView: vi.fn(),
    deleteView: vi.fn(),
    setLastView: vi.fn(),
  };
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: true, version: 0 }));
  await waitFor(() => expect(result.current.draft).toBeDefined());
  act(() => result.current.rename("Local"));
  current = { ...common, revision: "2", name: "Remote" };
  act(() => observer?.onReconnect());
  await waitFor(() => expect(result.current.conflict).toBe(true));
  expect(result.current.draft?.name).toBe("Local");
  expect(result.current.draft?.revision).toBe("1");
  act(() => result.current.discard());
  expect(result.current.draft?.name).toBe("Remote");
  expect(result.current.conflict).toBe(false);
});

it("retries ambiguous saves with the identical context on automatic and explicit retry", async () => {
  const failure = { code: "timeout", message: "timeout" };
  const personal = { ...common, id: "mine", scope: "personal" as const };
  const save = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure)
    .mockResolvedValue({ ...personal, revision: "2", name: "Local" });
  const views: ViewsExtension = {
    subscribePersonal: vi.fn(async () => ({ unsubscribe() {} })),
    listViews: vi.fn(async () => ({ common, personal: [personal], lastPersonalOrCommonId: "mine" })),
    createView: vi.fn(),
    saveView: save,
    deleteView: vi.fn(),
    setLastView: vi.fn(),
  };
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: false, version: 0 }));
  await waitFor(() => expect(result.current.draft).toBeDefined());
  act(() => result.current.rename("Local"));
  await act(async () => {
    expect(await result.current.save()).toBe(false);
  });
  await act(async () => {
    expect(await result.current.save()).toBe(true);
  });
  expect(save).toHaveBeenCalledTimes(3);
  expect(save.mock.calls[0]?.[3]).toEqual(save.mock.calls[1]?.[3]);
  expect(save.mock.calls[1]?.[3]).toEqual(save.mock.calls[2]?.[3]);
  expect(save.mock.calls[0]?.[2]).toEqual(save.mock.calls[2]?.[2]);
});
