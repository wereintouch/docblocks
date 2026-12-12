// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useRef } from "react";

import { useBoardAnchor } from "../src/database/board/use-board-anchor";

function Board({ ready, rows }: { ready: boolean; rows: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useBoardAnchor(ref, ready);
  return (
    <div ref={ref} data-slot="docblocks/board-lanes">
      {ready && (
        <section data-slot="docblocks/board-lane" data-lane-key='"a"'>
          <div data-slot="docblocks/board-scroll">
            {rows.map((id) => (
              <button key={id} data-slot="docblocks/board-card" data-row-id={id}>
                {id}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

afterEach(cleanup);

it("restores the next surviving card and focus after a refresh", () => {
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement
  ) {
    const id = this.dataset.rowId;
    const top = id === "a" ? -20 : id === "b" ? 30 : id === "c" ? 80 : 0;
    return { top, bottom: top + 50, left: 0, right: 100, width: 100, height: 50, x: 0, y: top, toJSON() {} };
  });
  const view = render(<Board ready rows={["a", "b", "c"]} />);
  const board = view.container.firstElementChild as HTMLDivElement;
  const scroll = board.querySelector<HTMLDivElement>('[data-slot="docblocks/board-scroll"]')!;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(500);
  scroll.scrollTop = 100;
  board.scrollLeft = 42;
  (board.querySelector('[data-row-id="c"]') as HTMLElement).focus();
  view.rerender(<Board ready={false} rows={[]} />);
  board.scrollLeft = 0;
  view.rerender(<Board ready rows={[]} />);
  view.rerender(<Board ready rows={["b", "c"]} />);
  const restored = board.querySelector<HTMLDivElement>('[data-slot="docblocks/board-scroll"]')!;
  expect(board.scrollLeft).toBe(42);
  expect(restored.scrollTop).toBe(50);
  expect(document.activeElement?.getAttribute("data-row-id")).toBe("c");
  rect.mockRestore();
  vi.restoreAllMocks();
});

it("does not steal focus after the user focuses outside", () => {
  const outside = document.createElement("button");
  document.body.append(outside);
  const view = render(<Board ready rows={["a"]} />);
  (view.container.querySelector('[data-row-id="a"]') as HTMLElement).focus();
  view.rerender(<Board ready={false} rows={[]} />);
  outside.focus();
  view.rerender(<Board ready rows={["a"]} />);
  expect(document.activeElement).toBe(outside);
  outside.remove();
});
