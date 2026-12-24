// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { forwardRef } from "react";
import type { ButtonHTMLAttributes } from "react";

import { BoardCard } from "../src/database/board/BoardCard";
import type { BoardLane, RowWire } from "../src/database/bridge";

const gesture = vi.hoisted(() => ({
  start: vi.fn(),
  end: vi.fn<(event: { type: string }, info: { point: { x: number; y: number } }) => void>(),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("framer-motion", () => ({
  useReducedMotion: () => true,
  motion: {
    button: forwardRef<
      HTMLButtonElement,
      ButtonHTMLAttributes<HTMLButtonElement> & {
        drag: boolean;
        onDragStart: () => void;
        onDragEnd: typeof gesture.end;
      }
    >(function Mock({ onDragStart, onDragEnd, drag: _drag, ...props }, ref) {
      gesture.start.mockImplementation(onDragStart);
      gesture.end.mockImplementation(onDragEnd);
      const {
        dragMomentum: momentum,
        dragSnapToOrigin: snap,
        transition,
        ...buttonProps
      } = props as typeof props & { dragMomentum: boolean; dragSnapToOrigin: boolean; transition: unknown };
      void [_drag, momentum, snap, transition];
      return <button {...buttonProps} ref={ref} />;
    }),
  },
}));
afterEach(cleanup);

const lanes: BoardLane[] = [
  { key: "a", label: "A", count: 1 },
  { key: "b", label: "B", count: 12 },
];
const row: RowWire = { id: "one", orderKey: 0, revision: "1", cells: {} };
const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
  x: left,
  y: top,
  width: right - left,
  height: bottom - top,
  toJSON: () => ({}),
});

it("uses card midpoint for before/after and ignores stale drags", () => {
  const onMove = vi.fn();
  const onOpen = vi.fn();
  function view(context: string) {
    return (
      <div data-slot="docblocks/board-lanes">
        <section data-slot="docblocks/board-lane" data-lane-key='"a"'>
          <BoardCard
            context={context}
            row={row}
            laneKey="a"
            lanes={lanes}
            sorted={false}
            canMove
            onMove={onMove}
            onOpen={onOpen}
          >
            One
          </BoardCard>
        </section>
        <section data-slot="docblocks/board-lane" data-lane-key='"b"'>
          <button data-slot="docblocks/board-card" data-row-id="ten">
            Ten
          </button>
        </section>
      </div>
    );
  }
  const { container, rerender } = render(view("v1"));
  const lane = container.querySelectorAll("section")[1]!;
  lane.getBoundingClientRect = () => rect(100, 0, 200, 200);
  screen.getByText("Ten").getBoundingClientRect = () => rect(100, 40, 200, 80);
  gesture.start();
  gesture.end({ type: "pointerup" }, { point: { x: 150, y: 45 } });
  expect(onMove).toHaveBeenLastCalledWith("b", { mode: "before", anchorRowId: "ten" });
  fireEvent.click(screen.getByText("One"));
  expect(onOpen).not.toHaveBeenCalled();
  gesture.start();
  gesture.end({ type: "pointerup" }, { point: { x: 150, y: 90 } });
  expect(onMove).toHaveBeenLastCalledWith("b", { mode: "after", anchorRowId: "ten" });
  gesture.start();
  rerender(view("v2"));
  gesture.end({ type: "pointerup" }, { point: { x: 150, y: 90 } });
  expect(onMove).toHaveBeenCalledTimes(2);
});
