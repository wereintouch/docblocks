// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { NamedViewConfig } from "../src/database/bridge";
import { NamedViewBar } from "../src/database/views/NamedViewBar";
import type { NamedViewBarProps } from "../src/database/views/NamedViewBar";
import { SwitchViewDialog } from "../src/database/views/SwitchViewDialog";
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
Element.prototype.hasPointerCapture = vi.fn(() => false);
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.scrollIntoView = vi.fn();
afterEach(cleanup);
describe("NamedViewBar", () => {
  it("protects dirty changes when switching and saves before selecting", async () => {
    const c = setup({ dirty: true });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "View" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Mine" }));
    expect(c.select).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Save changes before switching views?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save and switch" }));
    await waitFor(() => expect(c.select).toHaveBeenCalledWith("mine"));
    expect(c.save).toHaveBeenCalledOnce();
  });
  it("treats dialog cancellation as staying without saving or discarding", () => {
    const c = setup({ dirty: true });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "View" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Mine" }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(c.save).not.toHaveBeenCalled();
    expect(c.discard).not.toHaveBeenCalled();
    expect(c.select).not.toHaveBeenCalled();
  });
  it("does not dismiss or act while switching is busy", () => {
    const onStay = vi.fn();
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(
      <I18nextProvider i18n={createDocblocksI18nInstance("en")}>
        <SwitchViewDialog
          busy
          canSave
          saveDisabled={false}
          error={null}
          onStay={onStay}
          onSave={onSave}
          onDiscard={onDiscard}
        />
      </I18nextProvider>
    );
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
    for (const name of ["Stay", "Discard and switch", "Save and switch"]) {
      const button = screen.getByRole("button", { name });
      expect((button as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(onStay).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });
  it("keeps the draft and switch prompt when save fails", async () => {
    const save = vi.fn().mockResolvedValue(false);
    const c = setup({ dirty: true, save });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "View" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Mine" }));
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
    expect(screen.getByRole("dialog", { name: "Save as" })).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Copy name" }), { target: { value: "My view" } });
    fireEvent.click(screen.getByRole("button", { name: "Create copy" }));
    expect(c.copy).toHaveBeenCalledWith("My view");
  });
  it("closes the save-as popover without copying on Escape", async () => {
    const c = setup();
    const trigger = screen.getByRole("button", { name: "Save as" });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Save as" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save as" })).toBeNull());
    expect(c.copy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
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
