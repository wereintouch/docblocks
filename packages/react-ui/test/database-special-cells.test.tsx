// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useState } from "react";
import type { ReactNode } from "react";

import type { BridgeColumn } from "../src/database/bridge";
import { ValueInput } from "../src/database/filter-builder/ValueInput";
import { DatabaseCell } from "../src/database/grid/cells/DatabaseCell";
import { GridMentionContext } from "../src/database/grid/mention-context";
import type { MentionEntry, MentionProvider } from "../src/editor-provider";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { value: number; max: number }) =>
      values === undefined ? key : `${values.value}/${values.max}`,
  }),
}));

const RATING = {
  id: "cell",
  name: "Score",
  type: "rating",
  rating: { max: 100, style: "heart", color: "#aabbcc" },
} as const;
const USER: BridgeColumn = { id: "cell", name: "Contact", type: "user" };

it("selects a user filter by label and emits only the stable id", async () => {
  const onChange = vi.fn();
  const provider = {
    searchUsers: async () => [{ id: "u2", label: "Lin" }],
    searchDocs: async () => [],
    resolveLabel: () => "Ada",
  };
  render(
    <GridMentionContext value={provider}>
      <ValueInput column={USER} operator="is" value="u1" onChange={onChange} />
    </GridMentionContext>
  );
  fireEvent.click(screen.getByText("@Ada"));
  fireEvent.click(await screen.findByText("@Lin"));
  expect(onChange).toHaveBeenCalledWith("u2");
});

interface CellProps {
  value: unknown;
  revision?: string | null;
  provider?: MentionProvider;
}

function renderCell(column: BridgeColumn, initial: CellProps, wrap?: (cell: ReactNode, props: CellProps) => ReactNode) {
  const onChange = vi.fn<(value: unknown, revision?: string) => void>();
  function Harness(props: CellProps) {
    const [editing, setEditing] = useState(false);
    const end = () => setEditing(false);
    const cell = (
      <DatabaseCell
        rowId="row"
        column={column}
        value={props.value}
        revision={props.revision === null ? undefined : (props.revision ?? "original")}
        rowIndex={0}
        colIndex={0}
        first
        lastRow
        filterPending={false}
        dragDx={0}
        dragShifted={false}
        selected
        pasteHighlighted={false}
        singleSelected
        editing={editing}
        onChange={onChange}
        onPointerDown={end}
        onEditStart={() => setEditing(true)}
        onEditEnd={end}
        acceptCellClick={() => true}
      />
    );
    return wrap?.(cell, props) ?? cell;
  }
  const view = render(<Harness {...initial} />);
  const cell = view.container.querySelector<HTMLDivElement>('[data-slot="docblocks/database-cell"]');
  if (cell === null) throw new Error("Missing database cell");
  return {
    cell,
    onChange,
    open: () => fireEvent.doubleClick(cell),
    update: (next: CellProps) => view.rerender(<Harness {...next} />),
  };
}

afterEach(cleanup);

function renderUser(value: string | null, provider?: MentionProvider) {
  return renderCell(USER, { value, provider }, (cell, props) => (
    <GridMentionContext.Provider value={props.provider}>{cell}</GridMentionContext.Provider>
  ));
}

describe("user cells", () => {
  it("displays an unresolved user ID without opening a text editor", () => {
    const { open } = renderUser("opaque-id");
    expect(screen.getByText("@opaque-id")).toBeTruthy();
    open();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("special.userUnavailable")).toBeTruthy();
  });

  it("ignores out-of-order results and commits the ID from the user-only search", async () => {
    const reply = new Map<string, (entries: MentionEntry[]) => void>();
    const searchUsers = (query: string) => new Promise<MentionEntry[]>((resolve) => reply.set(query, resolve));
    const searchDocs = vi.fn(async () => [{ id: "doc", label: "Document" }]);
    const resolveLabel = vi.fn(() => "Current user");
    const { open, onChange } = renderUser("open-id", { searchUsers, searchDocs, resolveLabel });
    expect(screen.getByText("@Current user")).toBeTruthy();
    expect(resolveLabel).toHaveBeenCalledWith("user", "open-id");
    open();
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "old" } });
    fireEvent.change(input, { target: { value: "new" } });
    await act(async () => reply.get("new")?.([{ id: "opaque:42", label: "New result" }]));
    await act(async () => reply.get("old")?.([{ id: "stale", label: "Old result" }]));
    expect(screen.queryByRole("option", { name: "@Old result" })).toBeNull();
    expect(searchDocs).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "@New result" }).id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("opaque:42", "original");
  });

  it("shows empty and rejected searches and still lets the user clear the cell", async () => {
    const searchUsers = vi.fn(async (query: string) => {
      if (query === "fail") throw new Error("Unavailable");
      return [];
    });
    const { open, onChange } = renderUser("open-id", { searchUsers, searchDocs: async () => [] });
    open();
    const input = screen.getByRole("combobox");
    const status = () => screen.getByRole("status").textContent;
    await waitFor(() => expect(status()).toBe("special.userHint"));
    expect(searchUsers).toHaveBeenCalledWith("");
    fireEvent.change(input, { target: { value: "@nobody" } });
    await waitFor(() => expect(status()).toBe("special.userEmpty"));
    expect(searchUsers).toHaveBeenLastCalledWith("nobody");
    fireEvent.change(input, { target: { value: " @ " } });
    await waitFor(() => expect(status()).toBe("special.userHint"));
    expect(searchUsers).toHaveBeenLastCalledWith("");
    fireEvent.change(input, { target: { value: "fail" } });
    expect((await screen.findByRole("alert")).textContent).toBe("special.userError");
    fireEvent.click(screen.getByRole("button", { name: "special.userClear" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null, "original");
  });
});

describe("contact cells", () => {
  it.each([
    ["url", "https://example.com/a", "https://example.com/a"],
    ["email", "info@example.com", "mailto:info@example.com"],
    ["phone", "+1 (212) 555-0123", "tel:+12125550123"],
  ])("links a safe %s value while leaving text editable", (type, value, href) => {
    const { open, cell, onChange } = renderCell({ id: "cell", name: "Contact", type }, { value });
    expect(screen.getByRole("link", { name: value }).getAttribute("href")).toBe(href);
    expect(cell.dataset.selected).toBe("true");
    open();
    const input = screen.getByRole<HTMLInputElement>("textbox");
    expect(input.value).toBe(value);
    fireEvent.change(input, { target: { value: "new value" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("new value", "original");
  });

  it.each([
    ["url", "javascript:alert(1)"],
    ["url", "//example.com/a"],
    ["email", "info@example.com?bcc=other@example.com"],
    ["phone", "javascript:555-0123"],
  ])("renders an unsafe %s value as plain text", (type, value) => {
    renderCell({ id: "cell", name: "Contact", type }, { value });
    expect(screen.getByText(value)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("pins the original revision on grid teardown and reopens with the current value", () => {
    const { open, cell, update, onChange } = renderCell({ id: "cell", name: "Contact", type: "url" }, { value: "one" });
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "draft" } });
    update({ value: "one", revision: "newer" });
    fireEvent.pointerDown(cell);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("draft", "original");
    update({ value: "two", revision: "latest" });
    open();
    const input = screen.getByRole<HTMLInputElement>("textbox");
    expect(input.value).toBe("two");
    fireEvent.change(input, { target: { value: "discard me" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it.each([null, "newer"])("does not write a draft over a changed value (revision: %s)", (revision) => {
    const { open, cell, update, onChange } = renderCell(
      { id: "cell", name: "Contact", type: "email" },
      { value: "before@example.com", revision: null }
    );
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "draft@example.com" } });
    update({ value: "after@example.com", revision });
    fireEvent.pointerDown(cell);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "after@example.com" })).toBeTruthy();
  });
});

describe("rating cells", () => {
  it("displays a configured filled icon and lets keyboard users reach and commit the maximum", () => {
    const { open, onChange } = renderCell(RATING, { value: 3 });
    const display = screen.getByRole("img", { name: "3/100" });
    expect(display.querySelector('svg[fill="#aabbcc"]')).not.toBeNull();
    open();
    const selected = screen.getByRole("button", { name: "3/100" });
    expect(document.activeElement).toBe(selected);
    fireEvent.keyDown(selected, { key: "End" });
    const last = screen.getByRole("button", { name: "100/100" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Enter" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(100, "original");
  });

  it("clears a rating to null and never exposes editing on a computed column", () => {
    const { open, onChange } = renderCell({ id: "cell", name: "Score", type: "rating" }, { value: 2 });
    expect(screen.getByRole("img", { name: "2/5" })).toBeTruthy();
    open();
    fireEvent.click(screen.getByRole("button", { name: "special.ratingClear" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null, "original");
    cleanup();
    const computed = renderCell({ id: "cell", name: "Score", type: "rating", computed: true }, { value: 2 });
    computed.open();
    expect(screen.queryByRole("button")).toBeNull();
    expect(computed.onChange).not.toHaveBeenCalled();
  });
});
