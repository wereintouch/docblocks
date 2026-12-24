// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { forwardRef } from "react";
import type { ButtonHTMLAttributes } from "react";

import { BoardCard } from "../src/database/board/BoardCard";
import { BoardSettings } from "../src/database/board/BoardSettings";
import type { BoardLane, BridgeColumn, NamedViewConfig, RowWire } from "../src/database/bridge";

const gesture = vi.hoisted(() => ({ start: vi.fn(), end: vi.fn(), options: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => true,
  motion: {
    button: forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function Mock(props, ref) {
      const { onDragStart, onDragEnd, drag, dragMomentum, dragSnapToOrigin, dragElastic, transition, ...rest } =
        props as typeof props & {
          drag: boolean;
          dragMomentum: boolean;
          dragSnapToOrigin: boolean;
          dragElastic: boolean;
          transition: unknown;
        };
      gesture.start.mockImplementation(onDragStart as () => void);
      gesture.end.mockImplementation(onDragEnd as () => void);
      gesture.options({ drag, dragMomentum, dragSnapToOrigin, dragElastic, transition });
      return <button {...rest} ref={ref} />;
    }),
  },
}));
afterEach(cleanup);

const lanes: BoardLane[] = [{ key: "a", label: "A", count: 2 }];
const row: RowWire = { id: "one", orderKey: 0, revision: "1", cells: {} };

it("allows touch panning, describes the move control and disables missing neighbors", () => {
  render(
    <div data-slot="docblocks/board-lanes">
      <section data-slot="docblocks/board-lane" data-lane-key='"a"'>
        <BoardCard
          context="v1"
          row={row}
          laneKey="a"
          lanes={lanes}
          sorted={false}
          canMove
          onMove={vi.fn()}
          onOpen={vi.fn()}
        >
          First card
        </BoardCard>
        <button data-slot="docblocks/board-card" data-row-id="two">
          Second card
        </button>
      </section>
    </div>
  );
  expect(screen.getByRole("button", { name: "First card" }).style.touchAction).toBe("pan-x pan-y");
  expect(gesture.options).toHaveBeenLastCalledWith(
    expect.objectContaining({ drag: true, dragMomentum: false, dragElastic: false, transition: { duration: 0 } })
  );
  const move = screen.getByRole("button", { name: "move" });
  expect(move.getAttribute("aria-describedby")).toBeTruthy();
  expect(document.getElementById(move.getAttribute("aria-describedby")!)?.textContent).toContain("First card");
  fireEvent.click(move);
  const dialog = screen.getByRole("dialog");
  expect(dialog.getAttribute("aria-describedby")).toBe(move.getAttribute("aria-describedby"));
  expect(within(dialog).getByRole("button", { name: "moveUp" })).toHaveProperty("disabled", true);
  expect(within(dialog).getByRole("button", { name: "moveDown" })).toHaveProperty("disabled", false);
});

it("only lets mouse pointer presses reach the card drag listener", () => {
  render(
    <BoardCard
      context="v1"
      row={row}
      laneKey="a"
      lanes={lanes}
      sorted={false}
      canMove
      onMove={vi.fn()}
      onOpen={vi.fn()}
    >
      First card
    </BoardCard>
  );
  const card = screen.getByRole("button", { name: "First card" });
  const listener = vi.fn();
  card.addEventListener("pointerdown", listener);
  for (const pointerType of ["touch", "pen", "mouse"]) {
    const event = new Event("pointerdown", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    fireEvent(card, event);
  }
  expect(listener).toHaveBeenCalledTimes(1);
});

it("opens by keyboard after a drag", () => {
  const onOpen = vi.fn();
  render(
    <BoardCard context="v1" row={row} laneKey="a" lanes={lanes} sorted={false} canMove onMove={vi.fn()} onOpen={onOpen}>
      First card
    </BoardCard>
  );
  gesture.start();
  gesture.end({ type: "pointercancel" }, { point: { x: 0, y: 0 } });
  const card = screen.getByRole("button", { name: "First card" });
  fireEvent.keyDown(card, { key: "Enter" });
  fireEvent.click(card, { detail: 0 });
  expect(onOpen).toHaveBeenCalledOnce();
});

it("exposes selected settings and visibility purpose", () => {
  const columns: BridgeColumn[] = [{ id: "status", name: "Status", type: "text", refKind: "enum" }];
  const config: NamedViewConfig = {
    kind: "kanban",
    filter: { logic: "and", conditions: [] },
    sort: [],
    grid: { hiddenColumns: [] },
    board: { groupColumnId: "status", titleColumnId: null, fieldIds: [], laneOrder: [], hiddenLanes: [] },
  };
  render(<BoardSettings config={config} columns={columns} lanes={lanes} onChange={vi.fn()} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  expect(screen.getByRole("button", { name: "untitled" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("button", { name: "Status" })[0]!.getAttribute("aria-pressed")).toBe("true");
  const checkbox = screen.getByRole("checkbox", { name: "A" });
  expect(checkbox.getAttribute("aria-describedby")).toBeTruthy();
  expect(document.getElementById(checkbox.getAttribute("aria-describedby")!)?.textContent).toBe("visible");
});
