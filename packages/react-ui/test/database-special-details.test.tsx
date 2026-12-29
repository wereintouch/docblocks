// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { ComponentProps } from "react";

import { BoardCardFace } from "../src/database/board/BoardCardFace";
import { BoardRowDialog } from "../src/database/board/BoardRowDialog";
import type { BoardViewPreferences, BridgeColumn, RowWire } from "../src/database/bridge";
import { GridMentionContext } from "../src/database/grid/mention-context";
import type { MentionProvider } from "../src/editor-provider";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { value: number; max: number }) =>
      values === undefined ? key : `${values.value} out of ${values.max}`,
    i18n: { language: "en" },
  }),
}));

afterEach(cleanup);

const COLUMNS: BridgeColumn[] = [
  { id: "owner", name: "Owner", type: "user" },
  { id: "score", name: "Score", type: "rating", rating: { max: 7, style: "heart", color: "#aabbcc" } },
];
const PREFERENCES: BoardViewPreferences = {
  titleColumnId: null,
  groupColumnId: null,
  fieldIds: ["owner", "score"],
  laneOrder: [],
  hiddenLanes: [],
};
const ROW: RowWire = { id: "row", orderKey: 0, revision: "1", cells: { owner: "opaque:1", score: 2 } };
const PROVIDER: MentionProvider = {
  searchUsers: async () => [],
  searchDocs: async () => [],
  resolveLabel: (kind, id) => (kind === "user" && id === "opaque:1" ? "Alice" : null),
};

type DialogProps = ComponentProps<typeof BoardRowDialog>;

function renderDetails(overrides: Partial<DialogProps> = {}, provider?: MentionProvider) {
  const props = { row: ROW, columns: COLUMNS, preferences: PREFERENCES, refs: {}, onClose: vi.fn(), ...overrides };
  function dialog(row: DialogProps["row"]) {
    return (
      <GridMentionContext.Provider value={provider}>
        <BoardRowDialog {...props} row={row} />
      </GridMentionContext.Provider>
    );
  }
  const { rerender } = render(dialog(props.row));
  return { onClose: props.onClose, update: (row: DialogProps["row"]) => rerender(dialog(row)) };
}

it("displays resolved users and configured ratings on the card without nested controls", () => {
  render(
    <GridMentionContext.Provider value={PROVIDER}>
      <button type="button">
        <BoardCardFace row={ROW} columns={COLUMNS} preferences={PREFERENCES} refs={{}} />
      </button>
    </GridMentionContext.Provider>
  );
  expect(screen.getByText("@Alice")).toBeTruthy();
  expect(screen.queryByText(/opaque:1/)).toBeNull();
  expect(screen.getByRole("img", { name: "2 out of 7" }).querySelector('svg[fill="#aabbcc"]')).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByRole("link")).toBeNull();
});

it("keeps read-only details non-interactive and uses an ID fallback without a directory", () => {
  renderDetails();
  expect(screen.getByText("@opaque:1")).toBeTruthy();
  expect(screen.getByRole("img", { name: "2 out of 7" })).toBeTruthy();
  expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "close" })]);
});

it("searches users by keyboard and saves only the picked ID against the edit revision", async () => {
  const onSave = vi.fn().mockResolvedValue("3");
  const searchUsers = vi.fn(async (query: string) => (query === "Bob" ? [{ id: "opaque:2", label: "Bob" }] : []));
  const { update } = renderDetails({ onSave }, { ...PROVIDER, searchUsers });
  fireEvent.click(screen.getByRole("button", { name: "Owner: @Alice" }));
  update({ ...ROW, revision: "2" });
  const search = screen.getByRole<HTMLInputElement>("combobox");
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("");
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.change(search, { target: { value: "Bob" } });
  await screen.findByRole("option", { name: "@Bob" });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: "ArrowDown" });
  fireEvent.keyDown(search, { key: "Enter" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Owner: @Alice" })));
  expect(onSave).toHaveBeenCalledExactlyOnceWith("owner", "opaque:2", "1");
});

it("offers no free-text edit without a directory and can clear an existing user", async () => {
  const onSave = vi.fn().mockResolvedValue("2");
  renderDetails({ onSave });
  fireEvent.click(screen.getByRole("button", { name: "Owner: @opaque:1" }));
  expect(screen.getByRole<HTMLInputElement>("combobox").disabled).toBe(true);
  expect(screen.getByText("special.userUnavailable")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "special.userClear" }));
  await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
  expect(onSave).toHaveBeenCalledExactlyOnceWith("owner", null, "1");
});

it("focuses the rating on auto-edit, commits the keyboard choice, and waits for it before closing", async () => {
  let resolveSave!: (revision: string) => void;
  const receipt = new Promise<string>((resolve) => {
    resolveSave = resolve;
  });
  const onSave = vi.fn().mockReturnValue(receipt);
  const { onClose } = renderDetails({
    onSave,
    autoEdit: true,
    preferences: { ...PREFERENCES, titleColumnId: "score" },
  });
  const selected = screen.getByRole("button", { name: "2 out of 7" });
  expect(document.activeElement).toBe(selected);
  fireEvent.keyDown(selected, { key: "End" });
  const last = screen.getByRole("button", { name: "7 out of 7" });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith("score", 7, "1");
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => resolveSave("2"));
  expect(onClose).toHaveBeenCalledOnce();
});

it("clears a rating to null and does not retry a rejected write on close", async () => {
  const onSave = vi.fn().mockRejectedValue(new Error("Stale revision"));
  const { onClose } = renderDetails({ onSave });
  fireEvent.click(screen.getByRole("button", { name: "Score: 2 out of 7" }));
  fireEvent.click(screen.getByRole("button", { name: "special.ratingClear" }));
  expect((await screen.findByRole("alert")).textContent).toBe("fieldError");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "close" })));
  expect(onSave).toHaveBeenCalledExactlyOnceWith("score", null, "1");
  expect(onClose).not.toHaveBeenCalled();
});
