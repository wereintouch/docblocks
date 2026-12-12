// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { NamedViewConfig } from "../src/database/bridge";
import { NamedViewBar } from "../src/database/views/NamedViewBar";
import type { NamedViewBarProps } from "../src/database/views/NamedViewBar";
import { createDocblocksI18nInstance } from "../src/i18n";

const config = {
  kind: "grid",
  filter: { logic: "and", conditions: [] },
  sort: [],
  grid: {},
  board: { groupColumnId: null, titleColumnId: null, fieldIds: [], laneOrder: [], hiddenLanes: [] },
} satisfies NamedViewConfig;
const common = { id: "common", scope: "common" as const, name: "Common", revision: "1", config };
const personal = { ...common, id: "mine", scope: "personal" as const, name: "Mine" };
function setup(overrides: Partial<NamedViewBarProps["controller"]> = {}, grant = true, locale: "en" | "ru" = "en") {
  const controller = {
    list: { common, personal: [personal], lastPersonalOrCommonId: "common" },
    draft: common,
    dirty: false,
    conflict: false,
    busy: false,
    readDraft: () => common,
    select: vi.fn().mockResolvedValue(undefined),
    patch: vi.fn(),
    rename: vi.fn(),
    save: vi.fn().mockResolvedValue(true),
    copy: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    discard: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
  render(
    <I18nextProvider i18n={createDocblocksI18nInstance(locale)}>
      <NamedViewBar
        controller={controller}
        grants={{ read: true, editData: false, saveCommonView: grant, managePersonalViews: true }}
      />
    </I18nextProvider>
  );
  return controller;
}
afterEach(cleanup);
describe("NamedViewBar", () => {
  it("protects dirty changes when switching and saves before selecting", async () => {
    const c = setup({ dirty: true });
    fireEvent.change(screen.getByRole("combobox", { name: "View" }), { target: { value: "mine" } });
    expect(c.select).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save and switch" }));
    await waitFor(() => expect(c.select).toHaveBeenCalledWith("mine"));
    expect(c.save).toHaveBeenCalledOnce();
  });
  it("keeps the draft and switch prompt when save fails", async () => {
    const save = vi.fn().mockResolvedValue(false);
    const c = setup({ dirty: true, save });
    fireEvent.change(screen.getByRole("combobox", { name: "View" }), { target: { value: "mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and switch" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(c.select).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stay" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard and switch" }));
    expect(c.discard).toHaveBeenCalledOnce();
    expect(c.select).toHaveBeenCalledWith("mine");
  });
  it("offers personal copy rather than saving common for a reader", () => {
    const c = setup({ dirty: true }, false);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save as" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Copy name" }), { target: { value: "My view" } });
    fireEvent.click(screen.getByRole("button", { name: "Create copy" }));
    expect(c.copy).toHaveBeenCalledWith("My view");
  });
  it("requires confirmation before deleting a personal view", async () => {
    const c = setup({ draft: personal });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(c.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => expect(c.remove).toHaveBeenCalledOnce());
  });
  it("offers conflict recovery and localized labels", () => {
    const c = setup({ conflict: true, dirty: true }, true, "ru");
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Перечитать вид" }));
    expect(c.reload).toHaveBeenCalledOnce();
  });
});
