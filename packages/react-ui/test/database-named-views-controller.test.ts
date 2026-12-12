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
const personal = { ...common, id: "mine", scope: "personal" as const, name: "Mine" };
const grants = { read: true, editData: false, saveCommonView: true, managePersonalViews: true };
afterEach(cleanup);

it("watches before listing and drops an inaccessible dirty draft", async () => {
  let observer: PersonalViewObserver | undefined;
  let list = { common, personal: [personal], lastPersonalOrCommonId: "mine" };
  const views: ViewsExtension = {
    subscribePersonal: vi.fn(async (_id, value) => {
      observer = value;
      return { unsubscribe() {} };
    }),
    listViews: vi.fn(async () => list),
    createView: vi.fn(),
    saveView: vi.fn(),
    deleteView: vi.fn(),
    setLastView: vi.fn(),
  };
  const { result } = renderHook(() => useNamedViews({ tableId: "t", views, grants, embedded: false, version: 0 }));
  await waitFor(() => expect(result.current.draft?.id).toBe("mine"));
  expect(vi.mocked(views.subscribePersonal).mock.invocationCallOrder[0] ?? 0).toBeLessThan(
    vi.mocked(views.listViews).mock.invocationCallOrder[0] ?? 0
  );
  act(() => result.current.rename("Secret draft"));
  list = { ...list, personal: [] };
  act(() => observer?.onInvalidate());
  await waitFor(() => expect(result.current.draft?.id).toBe("common"));
  expect(result.current.dirty).toBe(false);
});
