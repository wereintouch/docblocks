// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardSettings } from "../src/database/board/BoardSettings";
import type { BoardLane, BridgeColumn, NamedViewConfig } from "../src/database/bridge";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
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
  fireEvent.click(screen.getByRole("button", { name: "Formula" }));
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, titleColumnId: "formula" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Formula" }));
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, fieldIds: ["formula"] } });
  fireEvent.click(screen.getAllByRole("button", { name: "Status" })[0]!);
  expect(onChange).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("checkbox", { name: "unassigned" }));
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, hiddenLanes: [] } });
  fireEvent.click(screen.getByRole("button", { name: "moveLeft unassigned" }));
  expect(onChange).toHaveBeenLastCalledWith({ board: { ...grouped.board, laneOrder: [null, "a"] } });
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
