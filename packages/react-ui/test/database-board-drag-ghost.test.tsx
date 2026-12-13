// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { forwardRef } from "react";
import type { ButtonHTMLAttributes } from "react";

import { BoardCard } from "../src/database/board/BoardCard";

const gesture = vi.hoisted(() => ({
  start: vi.fn<(event: { pointerType: string; clientX: number; clientY: number }) => void>(),
  move: vi.fn<(event: unknown, info: { point: { x: number; y: number } }) => void>(),
  end: vi.fn<(event: { type: string }, info: { point: { x: number; y: number } }) => void>(),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("framer-motion", () => ({
  useReducedMotion: () => true,
  motion: {
    button: forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>>(
      function Mock(props, ref) {
        const {
          onDragStart,
          onDrag,
          onDragEnd,
          drag,
          dragMomentum,
          dragElastic,
          dragSnapToOrigin,
          whileDrag,
          transition,
          ...rest
        } = props;
        gesture.start = onDragStart as typeof gesture.start;
        gesture.move = onDrag as typeof gesture.move;
        gesture.end = onDragEnd as typeof gesture.end;
        void [drag, dragMomentum, dragElastic, dragSnapToOrigin, whileDrag, transition];
        return <button {...rest} ref={ref} />;
      }
    ),
  },
}));
afterEach(cleanup);

it("renders a pointer-transparent fixed ghost outside the lane and removes it on cancellation or context change", () => {
  const onMove = vi.fn();
  function view(context: string) {
    return (
      <div style={{ overflow: "auto" }}>
        <BoardCard
          context={context}
          row={{ id: "one", orderKey: 0, revision: "1", cells: {} }}
          laneKey="a"
          lanes={[{ key: "a", label: "A", count: 1 }]}
          sorted={false}
          canMove
          onMove={onMove}
          onOpen={() => {}}
        >
          Card
        </BoardCard>
      </div>
    );
  }
  const { container, rerender } = render(view("one"));
  const card = container.querySelector('[data-slot="docblocks/board-card-container"]')!;
  card.getBoundingClientRect = () => ({
    left: 10,
    top: 20,
    width: 100,
    height: 50,
    right: 110,
    bottom: 70,
    x: 10,
    y: 20,
    toJSON: () => ({}),
  });
  act(() => gesture.start({ pointerType: "touch", clientX: 20, clientY: 30 }));
  expect(document.querySelector('[data-slot="docblocks/board-drag-ghost"]')).toBeNull();
  act(() => gesture.start({ pointerType: "mouse", clientX: 20, clientY: 30 }));
  act(() => gesture.move(null, { point: { x: 220, y: 230 } }));
  const ghost = document.querySelector<HTMLElement>('[data-slot="docblocks/board-drag-ghost"]')!;
  expect(ghost.parentElement).toBe(document.body);
  expect(ghost.className).toContain("pointer-events-none");
  expect(ghost.className).toContain("bg-muted");
  expect(card.className).toContain("bg-muted");
  expect(ghost.style.left).toBe("210px");
  expect(ghost.style.top).toBe("220px");
  expect(ghost.style.transform).toBe("");
  act(() => gesture.end({ type: "pointercancel" }, { point: { x: 220, y: 230 } }));
  expect(document.querySelector('[data-slot="docblocks/board-drag-ghost"]')).toBeNull();
  expect(onMove).not.toHaveBeenCalled();
  act(() => gesture.start({ pointerType: "mouse", clientX: 20, clientY: 30 }));
  rerender(view("two"));
  expect(document.querySelector('[data-slot="docblocks/board-drag-ghost"]')).toBeNull();
});

it("highlights only valid drag destinations and clears them on cancellation and context change", () => {
  const lanes = [
    { key: "a", label: "A", count: 1 },
    { key: null, label: "Empty", count: 0 },
  ];
  const view = (context: string) => (
    <div data-slot="docblocks/board-lanes">
      <section data-slot="docblocks/board-lane" data-lane-key='"a"'>
        <BoardCard
          context={context}
          row={{ id: "one", orderKey: 0, revision: "1", cells: {} }}
          laneKey="a"
          lanes={lanes}
          sorted
          canMove
          onMove={vi.fn()}
          onOpen={vi.fn()}
        >
          Card
        </BoardCard>
      </section>
      <section data-slot="docblocks/board-lane" data-lane-key="null" />
    </div>
  );
  const { container, rerender } = render(view("one"));
  const destination = container.querySelectorAll("section")[1]!;
  destination.getBoundingClientRect = () => ({
    left: 100,
    right: 200,
    top: 0,
    bottom: 100,
    width: 100,
    height: 100,
    x: 100,
    y: 0,
    toJSON: () => ({}),
  });
  act(() => gesture.start({ pointerType: "mouse", clientX: 0, clientY: 0 }));
  act(() => gesture.move(null, { point: { x: 150, y: 50 } }));
  expect(destination.dataset.dropTarget).toBe("true");
  act(() => gesture.move(null, { point: { x: 300, y: 50 } }));
  expect(destination.dataset.dropTarget).toBeUndefined();
  act(() => gesture.move(null, { point: { x: 150, y: 50 } }));
  act(() => gesture.end({ type: "pointercancel" }, { point: { x: 150, y: 50 } }));
  expect(destination.dataset.dropTarget).toBeUndefined();
  act(() => gesture.start({ pointerType: "mouse", clientX: 0, clientY: 0 }));
  act(() => gesture.move(null, { point: { x: 150, y: 50 } }));
  rerender(view("two"));
  expect(destination.dataset.dropTarget).toBeUndefined();
});
