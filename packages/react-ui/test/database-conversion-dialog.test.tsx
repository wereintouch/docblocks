// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { BridgeColumn, ConversionOption, ConversionPreview, ConversionsExtension } from "../src/database/bridge";
import { ConversionDialog } from "../src/database/grid/conversion/ConversionDialog";
import { DocblocksI18nProvider } from "../src/i18n";
import { deferred } from "./database-stream-recovery.helpers";

beforeAll(() => {
  // jsdom does not implement the native dialog's modal lifecycle.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(cleanup);
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

const COLUMN: BridgeColumn = { id: "code", name: "Code", type: "text" };
const PREVIEW: ConversionPreview = {
  previewId: "preview-1",
  columnRevision: "rev-1",
  asOfSeq: 20,
  samples: [{ rowId: "r1", before: "001", after: "1" }],
  invalidCount: 0,
  issues: [],
  dependencies: [],
};

function setup(column = COLUMN, targets: ConversionOption[] = [{ type: "integer", policy: "strict" }]) {
  const conversions = {
    getConversionOptions: vi.fn<ConversionsExtension["getConversionOptions"]>().mockResolvedValue({
      targets,
      revision: "rev-1",
    }),
    previewConversion: vi.fn<ConversionsExtension["previewConversion"]>().mockResolvedValue(PREVIEW),
    applyConversion: vi.fn<ConversionsExtension["applyConversion"]>(),
  };
  const onApply = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
  const onIssue = vi.fn();
  const onClose = vi.fn();
  const props = { column, conversions, onApply, onClose, onIssue };
  const element = (tableId: string, locale = "en") => (
    <DocblocksI18nProvider locale={locale}>
      <ConversionDialog tableId={tableId} {...props} />
    </DocblocksI18nProvider>
  );
  const view = render(element("table-a"));
  return { ...view, ...props, element };
}

const select = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Target type" });
const previewButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Preview conversion" });
const applyButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Apply conversion" });

async function selectTarget(name: string) {
  const option = await screen.findByRole<HTMLOptionElement>("option", { name });
  fireEvent.change(select(), { target: { value: option.value } });
}

it("uses server targets and renders a full-table preview without making a write", async () => {
  const { conversions, onIssue, onApply } = setup(COLUMN, [
    { type: "integer", policy: "strict" },
    { type: "boolean", policy: "unsupported" },
    { type: "enum", many: true, policy: "strict" },
  ]);
  conversions.previewConversion.mockResolvedValueOnce({
    ...PREVIEW,
    invalidCount: 12,
    issues: [{ rowId: "r17", reason: "invalid_integer" }],
    dependencies: [
      { kind: "filter", scope: "personal" },
      { kind: "board", scope: "common" },
      { kind: "formula", columnId: "derived", blocking: false },
    ],
  });
  expect(screen.getByRole("dialog", { name: "Change type: Code" })).toBeTruthy();
  expect(applyButton().disabled).toBe(true);
  await selectTarget("Integer");
  expect(screen.queryByRole("option", { name: "Decimal" })).toBeNull();
  expect(screen.queryByRole("option", { name: "Multi-enum" })).toBeNull();
  const unsupported = screen.getByRole<HTMLOptionElement>("option", { name: /Checkbox.*Not supported/ });
  expect(unsupported.disabled).toBe(true);
  fireEvent.change(select(), { target: { value: unsupported.value } });
  expect(previewButton().disabled).toBe(true);
  fireEvent.click(previewButton());
  expect(conversions.previewConversion).not.toHaveBeenCalled();
  await selectTarget("Integer");
  fireEvent.click(previewButton());
  expect(conversions.getConversionOptions).toHaveBeenCalledWith("table-a", "code");
  expect(conversions.previewConversion).toHaveBeenCalledWith("table-a", "code", { target: { type: "integer" } });
  await screen.findByText("Invalid rows: 12");
  expect(screen.getByText("001")).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
  expect(screen.getByText(/your personal views/i)).toBeTruthy();
  expect(screen.getByText(/common view.*grouping/i)).toBeTruthy();
  expect(screen.getByText(/derived.*depends on this column/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /r1: 001 → 1/ }));
  fireEvent.click(screen.getByRole("button", { name: /r17.*Invalid integer/ }));
  expect(onIssue.mock.calls).toEqual([["r1"], ["r17"]]);
  expect(applyButton().disabled).toBe(true);
  fireEvent.click(applyButton());
  expect(onApply).not.toHaveBeenCalled();
  expect(conversions.applyConversion).not.toHaveBeenCalled();
});

it("requires an explicit timezone and ignores a preview superseded by a timezone change", async () => {
  const { conversions } = setup({ ...COLUMN, type: "date" }, [{ type: "timestamptz", policy: "strict" }]);
  const { gate, release } = deferred();
  conversions.previewConversion
    .mockImplementationOnce(async () => {
      await gate;
      return { ...PREVIEW, previewId: "old", invalidCount: 7 };
    })
    .mockResolvedValueOnce({ ...PREVIEW, dependencies: [{ kind: "board", scope: "personal" }] });
  await selectTarget("Date & time");
  const timezone = screen.getByRole("textbox", { name: "Time zone" });
  expect(previewButton().disabled).toBe(true);
  fireEvent.change(timezone, { target: { value: "Europe/Paris" } });
  fireEvent.click(previewButton());
  expect(conversions.previewConversion).toHaveBeenLastCalledWith("table-a", "code", {
    target: { type: "timestamptz" },
    timezone: "Europe/Paris",
  });
  fireEvent.change(timezone, { target: { value: "UTC" } });
  expect(applyButton().disabled).toBe(true);
  fireEvent.click(previewButton());
  expect(conversions.previewConversion).toHaveBeenLastCalledWith("table-a", "code", {
    target: { type: "timestamptz" },
    timezone: "UTC",
  });
  await screen.findByText("Invalid rows: 0");
  await act(async () => release());
  expect(screen.queryByText("Invalid rows: 7")).toBeNull();
  expect(applyButton().disabled).toBe(false);
});

it("blocks conversion when the server reports invalid rows outside the returned issues", async () => {
  const { conversions } = setup();
  conversions.previewConversion.mockResolvedValueOnce({ ...PREVIEW, invalidCount: 1 });
  await selectTarget("Integer");
  fireEvent.click(previewButton());
  await screen.findByText("Invalid rows: 1");
  expect(applyButton().disabled).toBe(true);
  expect(previewButton().disabled).toBe(false);
});

it("blocks a dependent formula even when no rows are invalid", async () => {
  const { conversions } = setup();
  conversions.previewConversion.mockResolvedValueOnce({
    ...PREVIEW,
    dependencies: [{ kind: "formula", columnId: "derived", blocking: true }],
  });
  await selectTarget("Integer");
  fireEvent.click(previewButton());
  await screen.findByText("Invalid rows: 0");
  expect(screen.getByText(/derived.*blocks conversion/i)).toBeTruthy();
  expect(applyButton().disabled).toBe(true);
});

it.each(["conflict", "validation"] as const)(
  "requires explicit re-preview after apply rejects with %s",
  async (code) => {
    const { conversions, onApply, onClose } = setup();
    const { gate, release } = deferred();
    onApply.mockImplementationOnce(async () => {
      await gate;
      throw new BridgeError(code, "Rejected");
    });
    conversions.previewConversion
      .mockResolvedValueOnce(PREVIEW)
      .mockResolvedValueOnce({ ...PREVIEW, previewId: "fresh" });
    await selectTarget("Integer");
    fireEvent.click(previewButton());
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    act(() => {
      applyButton().click();
      applyButton().click();
    });
    expect(onApply).toHaveBeenCalledExactlyOnceWith("preview-1");
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => release());
    expect((await screen.findByRole("alert")).textContent).toMatch(/preview again/i);
    expect(applyButton().disabled).toBe(true);
    expect(conversions.previewConversion).toHaveBeenCalledTimes(1);
    fireEvent.click(previewButton());
    await waitFor(() => expect(applyButton().disabled).toBe(false));
    fireEvent.click(applyButton());
    expect(onApply).toHaveBeenLastCalledWith("fresh");
    expect(onClose).not.toHaveBeenCalled();
    expect(conversions.applyConversion).not.toHaveBeenCalled();
  }
);

it("localizes accessible controls and delegates cancel to the parent", async () => {
  const { element, onClose, rerender } = setup();
  rerender(element("table-a", "ru"));
  const dialog = screen.getByRole("dialog", { name: "Изменение типа: Code" });
  expect(await screen.findByRole("combobox", { name: "Новый тип" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Отмена" })).toBeTruthy();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("ignores options for a previous table and requests the enum cardinality from the current table", async () => {
  const { conversions, element, rerender } = setup({ ...COLUMN, refKind: "enum", refMany: true });
  const { gate, release } = deferred();
  conversions.getConversionOptions.mockImplementationOnce(async () => {
    await gate;
    return { targets: [], revision: "old" };
  });
  rerender(element("table-b"));
  conversions.getConversionOptions.mockResolvedValueOnce({
    targets: [{ type: "enum", many: false, policy: "strict" }],
    revision: "rev-1",
  });
  rerender(element("table-c"));
  await selectTarget("Enum");
  await act(async () => release());
  fireEvent.click(previewButton());
  expect(conversions.previewConversion).toHaveBeenCalledWith("table-c", "code", {
    target: { type: "enum", many: false },
  });
});
