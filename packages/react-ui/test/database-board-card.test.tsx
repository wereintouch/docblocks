// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  expect(screen.getByText("no")).toBeTruthy();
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
  expect(within(dialog).getByText("Task")).toBeTruthy();
  expect(within(dialog).queryAllByRole("textbox")).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole("button", { name: "close" }));
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
