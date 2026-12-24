// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardCardFace, BoardRowDialog } from "../src/database/board/BoardCardFace";
import type { BoardViewPreferences, BridgeColumn, RowWire } from "../src/database/bridge";
import { refEntryKey, refEntryOf } from "../src/database/grid/use-ref-tables";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));
afterEach(cleanup);

const columns: BridgeColumn[] = [
  { id: "title", name: "Title", type: "text" },
  { id: "amount", name: "Amount", type: "numeric", exactNumber: "numeric" },
  { id: "owner", name: "Owner", type: "text", refKind: "row", refTableId: "people" },
  { id: "done", name: "Done", type: "boolean" },
  { id: "formula", name: "Formula", type: "numeric", computed: true },
];
const preferences: BoardViewPreferences = {
  titleColumnId: "title",
  groupColumnId: null,
  fieldIds: ["amount", "owner", "done", "formula"],
  laneOrder: [],
  hiddenLanes: [],
};
const row: RowWire = {
  id: "r1",
  orderKey: 0,
  revision: "1",
  cells: { title: "Task", amount: "9007199254740993.123456789", owner: "secret-id", done: false, formula: null },
  cellErrors: { formula: { code: "division_by_zero" } },
};
const key = refEntryKey(refEntryOf(columns[2]!)!);
const refs = { [key]: { rowIds: ["secret-id"], displays: { "secret-id": "Alice" }, colors: {} } };

it("renders chosen fields with exact values, resolved labels and formula errors without interactive descendants", () => {
  const { container } = render(
    <button>
      <BoardCardFace row={row} columns={columns} preferences={preferences} refs={refs} />
    </button>
  );
  expect(screen.getByText("Task")).toBeTruthy();
  expect(screen.getByText("9007199254740993.123456789")).toBeTruthy();
  expect(screen.getByText("Alice")).toBeTruthy();
  expect(container.querySelector('[data-slot="checkbox"]')?.getAttribute("data-state")).toBe("unchecked");
  expect(screen.getByRole("alert").textContent).toContain("formulaError");
  expect(container.textContent).not.toContain("secret-id");
  expect(container.querySelectorAll("button")).toHaveLength(1);
});

it("uses a fallback for an errored title and never exposes unresolved reference IDs", () => {
  const errored = { ...row, cellErrors: { title: { code: "division_by_zero" as const } } };
  render(<BoardCardFace row={errored} columns={columns} preferences={preferences} refs={{}} />);
  expect(screen.getByText("untitled")).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByText("unavailable")).toBeTruthy();
  expect(document.body.textContent).not.toContain("secret-id");
});

it("preserves fractional seconds on a no-op and when changing only the day", async () => {
  const onSave = vi.fn();
  const instant = "2026-01-01T12:00:00.500Z";
  render(
    <BoardRowDialog
      row={{ ...row, cells: { title: instant } }}
      columns={[{ id: "title", name: "Time", type: "timestamptz" }]}
      preferences={preferences}
      refs={{}}
      onSave={onSave}
      onClose={vi.fn()}
      autoEdit
    />
  );
  const picker = screen.getByRole("group", { name: "Time" });
  expect(picker.querySelector('[data-slot="time-segments"]')).toBeTruthy();
  expect(picker.querySelector('[type="datetime-local"]')).toBeNull();
  fireEvent.blur(picker);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(within(picker).getByRole("button", { name: /January 15/ }));
  fireEvent.blur(picker);
  const expected = new Date(instant);
  expected.setDate(15);
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("title", expected.toISOString(), "1"));
});

it("edits a field using the revision captured at edit start", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const { rerender } = render(
    <BoardRowDialog
      row={row}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={onClose}
      onSave={onSave}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: /Title/ }));
  rerender(
    <BoardRowDialog
      row={{ ...row, revision: "2" }}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={onClose}
      onSave={onSave}
    />
  );
  const input = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(input, { target: { value: "編" } });
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "Updated" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Title" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("title", "Updated", "1"));
});

it("auto-edits the title, rejects invalid exact numbers and cancels without saving", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <BoardRowDialog
      row={row}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={vi.fn()}
      onSave={onSave}
      autoEdit
    />
  );
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Title" }));
  fireEvent.click(screen.getByRole("button", { name: /Amount/ }));
  await screen.findByRole("textbox", { name: "Amount" });
  fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1e9" } });
  fireEvent.blur(screen.getByRole("textbox", { name: "Amount" }));
  expect(screen.getAllByRole("alert").some((node) => node.textContent === "fieldError")).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "cancel" }));
  expect(onSave).not.toHaveBeenCalled();
});

it("selects reference values and reports save failures without leaking errors", async () => {
  const onSave = vi.fn().mockRejectedValue(new Error("secret"));
  render(
    <BoardRowDialog
      row={row}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={vi.fn()}
      onSave={onSave}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: /Owner/ }));
  fireEvent.click(screen.getByRole("button", { name: "—" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("owner", null, "1"));
  expect(await screen.findByText("fieldError")).toBeTruthy();
  expect(document.body.textContent).not.toContain("secret");
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  await act(async () => {});
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("searchbox")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "cancel" }));
  expect(screen.queryByRole("searchbox")).toBeNull();
});

it("saves multiple reference selections with Enter", async () => {
  const manyColumns = columns.map((column) => (column.id === "owner" ? { ...column, refMany: true } : column));
  const manyRefs = {
    [key]: { rowIds: ["secret-id", "other"], displays: { "secret-id": "Alice", other: "Bob" }, colors: {} },
  };
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <BoardRowDialog
      row={row}
      columns={manyColumns}
      preferences={preferences}
      refs={manyRefs}
      onClose={vi.fn()}
      onSave={onSave}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: /Owner/ }));
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Bo" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Bob" }));
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: "Enter" });
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("owner", ["secret-id", "other"], "1"));
});

it("saves after three seconds of inactivity without moving focus", async () => {
  vi.useFakeTimers();
  const onSave = vi.fn().mockResolvedValue("2");
  render(
    <BoardRowDialog
      row={row}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={vi.fn()}
      onSave={onSave}
      autoEdit
    />
  );
  const input = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(input, { target: { value: "Idle" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2999);
  });
  expect(onSave).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(onSave).toHaveBeenCalledWith("title", "Idle", "1");
  expect(document.activeElement).toBe(input);
  vi.useRealTimers();
});

it("flushes later typing with the receipt revision before closing", async () => {
  let resolve!: (revision: string) => void;
  const onSave = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        })
    )
    .mockResolvedValue("3");
  const onClose = vi.fn();
  render(
    <BoardRowDialog
      row={row}
      columns={columns}
      preferences={preferences}
      refs={refs}
      onClose={onClose}
      onSave={onSave}
      autoEdit
    />
  );
  const input = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(input, { target: { value: "First" } });
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  fireEvent.change(input, { target: { value: "Second" } });
  fireEvent.blur(input);
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    resolve("2");
  });
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith("title", "Second", "2"));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it("shows a named read-only modal and closes through its button and cancel event", () => {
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
  const onClose = vi.fn();
  render(<BoardRowDialog row={row} columns={columns} preferences={preferences} refs={refs} onClose={onClose} />);
  const dialog = screen.getByRole("dialog", { name: "rowDetails" });
  expect(document.activeElement).toBe(within(dialog).getByRole("heading"));
  expect(within(dialog).getByText("Task")).toBeTruthy();
  expect(within(dialog).queryAllByRole("textbox")).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole("button", { name: "close" }));
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
