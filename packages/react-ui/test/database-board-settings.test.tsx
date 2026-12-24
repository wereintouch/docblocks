// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardSettings } from "../src/database/board/BoardSettings";
import type { BoardLane, BridgeColumn, NamedViewConfig } from "../src/database/bridge";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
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
afterEach(cleanup);

const columns: BridgeColumn[] = [
  { id: "status", name: "Status", type: "text", refKind: "enum" },
  { id: "other", name: "Other", type: "text", refKind: "enum" },
  { id: "multi", name: "Multi", type: "text", refKind: "enum", refMany: true },
  { id: "formula", name: "Formula", type: "text", computed: true },
];
const lanes: BoardLane[] = [
  { key: "a", label: "A", count: 1 },
  { key: null, label: "", count: 0 },
];
const config: NamedViewConfig = {
  kind: "kanban",
  filter: { logic: "and", conditions: [] },
  sort: [],
  grid: { hiddenColumns: ["formula"] },
  board: { groupColumnId: null, titleColumnId: null, fieldIds: [], laneOrder: ["a"], hiddenLanes: [null] },
};

it("switches layouts without changing stored preferences and offers only single enum grouping", () => {
  const onChange = vi.fn();
  render(<BoardSettings config={config} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "grid" }));
  expect(onChange).toHaveBeenLastCalledWith({ kind: "grid" });
  expect(screen.queryByRole("button", { name: "Multi" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Status" }));
  expect(onChange).toHaveBeenLastCalledWith({
    board: { ...config.board, groupColumnId: "status", laneOrder: [], hiddenLanes: [] },
  });
});

it("edits board preferences including nullable lane without affecting grid", () => {
  const onChange = vi.fn();
  const grouped = { ...config, board: { ...config.board, groupColumnId: "status" } };
  render(<BoardSettings config={grouped} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  expect(screen.getByRole("dialog", { name: "settings" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Formula" }));
  const face = within(screen.getByRole("group", { name: "fields" }));
  const details = within(screen.getByRole("group", { name: "detailFields" }));
  expect(face.getByRole("checkbox", { name: "Formula" })).toHaveProperty("disabled", true);
  fireEvent.click(face.getByRole("checkbox", { name: "Multi" }));
  expect(details.getByRole("checkbox", { name: "Multi" }).getAttribute("aria-checked")).toBe("false");
  expect(details.getByRole("checkbox", { name: "Formula" }).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(details.getByRole("checkbox", { name: "Formula" }));
  fireEvent.click(details.getByRole("checkbox", { name: "Other" }));
  expect(face.getByRole("checkbox", { name: "Other" }).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(screen.getByRole("checkbox", { name: "unassigned" }));
  const grip = screen.getByRole("button", { name: "reorderLane unassigned" });
  fireEvent.keyDown(grip, { key: "ArrowUp" });
  expect(screen.queryByRole("button", { name: "moveLeft unassigned" })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "toolbar.apply" }));
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenCalledWith({
    board: {
      ...grouped.board,
      titleColumnId: "formula",
      fieldIds: ["multi"],
      detailFieldIds: ["formula", "other"],
      hiddenLanes: [],
      laneOrder: [null, "a"],
    },
  });
});

it("preserves legacy detail fields on a face-only edit and accepts an empty dialog selection", () => {
  const onChange = vi.fn();
  const grouped = { ...config, board: { ...config.board, groupColumnId: "status", fieldIds: ["multi"] } };
  render(<BoardSettings config={grouped} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />);
  const open = () => fireEvent.click(screen.getByRole("button", { name: "settings" }));
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "toolbar.apply" }));
  const toggle = (name: string) =>
    fireEvent.click(within(screen.getByRole("group", { name })).getByRole("checkbox", { name: "Multi" }));
  open();
  apply();
  expect(onChange).not.toHaveBeenCalled();
  open();
  toggle("detailFields");
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  expect(onChange).not.toHaveBeenCalled();
  open();
  toggle("fields");
  apply();
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, fieldIds: [], detailFieldIds: ["multi"] } });
  open();
  toggle("detailFields");
  apply();
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, detailFieldIds: [] } });
});

it("discards drafts on close and merges edited fields with concurrent preferences", () => {
  const onChange = vi.fn();
  const grouped = { ...config, board: { ...config.board, groupColumnId: "status" } };
  const view = render(
    <BoardSettings config={grouped} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />
  );
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Formula" }));
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  expect(screen.getByRole("button", { name: "Formula" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Formula" }));
  const updated = { ...grouped, board: { ...grouped.board, fieldIds: ["other"] } };
  view.rerender(
    <BoardSettings config={updated} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />
  );
  fireEvent.click(screen.getByRole("button", { name: "toolbar.apply" }));
  expect(onChange).toHaveBeenCalledWith({ board: { ...updated.board, titleColumnId: "formula", detailFieldIds: [] } });
});

it("keeps the previous title in the dialog on a legacy title-only change", () => {
  const onChange = vi.fn();
  const board = { ...config.board, groupColumnId: "status", titleColumnId: "multi", fieldIds: ["other"] };
  render(
    <BoardSettings config={{ ...config, board }} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />
  );
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Formula" }));
  fireEvent.click(screen.getByRole("button", { name: "toolbar.apply" }));
  expect(onChange).toHaveBeenCalledWith({
    board: { ...board, titleColumnId: "formula", detailFieldIds: ["multi", "other"] },
  });
});

it("drafts grouping changes and discards them on Escape", () => {
  const onChange = vi.fn();
  const grouped = { ...config, board: { ...config.board, groupColumnId: "status" } };
  render(<BoardSettings config={grouped} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Other" })[0]!);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Other" })[0]!);
  fireEvent.click(screen.getByRole("button", { name: "toolbar.apply" }));
  expect(onChange).toHaveBeenCalledWith({
    board: { ...grouped.board, groupColumnId: "other", laneOrder: [], hiddenLanes: [] },
  });
});

it("offers repair without clearing preferences for an invalid grouping", () => {
  const onChange = vi.fn();
  const invalid = { ...config, board: { ...config.board, groupColumnId: "multi" } };
  render(<BoardSettings config={invalid} columns={columns} lanes={lanes} onChange={onChange} disabled={false} />);
  expect(screen.getByText("chooseGroup")).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Other" }));
  expect(onChange).toHaveBeenCalledWith({
    board: { ...invalid.board, groupColumnId: "other", laneOrder: [], hiddenLanes: [] },
  });
});

it("disables changes while retaining the layout switch", () => {
  const onChange = vi.fn();
  render(<BoardSettings config={config} columns={columns} lanes={lanes} onChange={onChange} disabled />);
  expect(screen.getByRole("button", { name: "grid" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Status" })).toHaveProperty("disabled", true);
  expect(onChange).not.toHaveBeenCalled();
});
