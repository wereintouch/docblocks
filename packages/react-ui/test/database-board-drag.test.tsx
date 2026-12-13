// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardCard } from "../src/database/board/BoardCard";
import type { BoardLane, RowWire } from "../src/database/bridge";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

const lanes: BoardLane[] = [
  { key: "a", label: "A", color: "red", count: 2 },
  { key: "b", label: "B", count: 12 },
  { key: null, label: "", count: 0 },
];
const row: RowWire = { id: "one", orderKey: 0, revision: "1", cells: {} };

function setup(sorted = false, canMove = true) {
  const onMove = vi.fn();
  const onOpen = vi.fn();
  render(
    <div data-slot="docblocks/board-lanes">
      <section data-slot="docblocks/board-lane" data-lane-key='"a"'>
        <BoardCard
          context="v1"
          row={row}
          laneKey="a"
          lanes={lanes}
          sorted={sorted}
          canMove={canMove}
          onMove={onMove}
          onOpen={onOpen}
        >
          One
        </BoardCard>
        <button data-slot="docblocks/board-card" data-row-id="two">
          Two
        </button>
      </section>
      <section data-slot="docblocks/board-lane" data-lane-key='"b"'>
        <button data-slot="docblocks/board-card" data-row-id="ten">
          Ten
        </button>
      </section>
      <section data-slot="docblocks/board-lane" data-lane-key="null" />
    </div>
  );
  return { onMove, onOpen };
}

it("opens in read-only mode without move controls", () => {
  const { onOpen } = setup(false, false);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  expect(onOpen).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "move" })).toBeNull();
});

it("moves relative to loaded cards, and only uses emptyLane for an empty count", () => {
  const { onMove } = setup();
  fireEvent.click(screen.getByRole("button", { name: "move" }));
  const menu = screen.getByRole("dialog");
  const currentLane = within(menu).getByRole("button", { name: "A" });
  expect(currentLane.hasAttribute("disabled")).toBe(true);
  expect(currentLane.querySelector('[style*="red"]')).toBeTruthy();
  fireEvent.click(within(menu).getByRole("button", { name: "moveDown" }));
  expect(onMove).toHaveBeenLastCalledWith("a", { mode: "after", anchorRowId: "two" });
  fireEvent.click(screen.getByRole("button", { name: "move" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "B" }));
  expect(onMove).toHaveBeenLastCalledWith("b", { mode: "after", anchorRowId: "ten" });
  fireEvent.click(screen.getByRole("button", { name: "move" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "unassigned" }));
  expect(onMove).toHaveBeenLastCalledWith(null, { mode: "emptyLane" });
});

it("allows only cross-lane keepOrder when sorted", () => {
  const { onMove } = setup(true);
  fireEvent.click(screen.getByRole("button", { name: "move" }));
  const menu = screen.getByRole("dialog");
  expect(within(menu).queryByRole("button", { name: "moveDown" })).toBeNull();
  fireEvent.click(within(menu).getByRole("button", { name: "B" }));
  expect(onMove).toHaveBeenCalledWith("b", { mode: "keepOrder" });
});
