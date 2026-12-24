// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

import { useVisibleLanes } from "../src/database/board/use-visible-lanes";
import type { BoardLaneKey } from "../src/database/bridge";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Board({ keys, rendered = keys }: { keys: BoardLaneKey[]; rendered?: BoardLaneKey[] }) {
  const { scrollerRef, visible } = useVisibleLanes(keys);
  return (
    <>
      <output data-testid="visible">{JSON.stringify(visible)}</output>
      <div data-testid="ancestor">
        <div ref={scrollerRef} data-testid="scroller">
          {rendered.map((key) => (
            <section key={JSON.stringify(key)} data-slot="docblocks/board-lane" data-lane-key={JSON.stringify(key)} />
          ))}
        </div>
      </div>
    </>
  );
}

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
  return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
}

it("uses a bounded no-layout fallback and handles fresh arrays and changed keys", async () => {
  const { rerender } = render(<Board keys={["a", null, "b"]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('["a"]'));
  rerender(<Board keys={["a", null, "b"]} />);
  expect(screen.getByTestId("visible").textContent).toBe('["a"]');
  rerender(<Board keys={[null, "b"]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[null]"));
  rerender(<Board keys={[]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[]"));
});

it("tracks intersection, input ordering, hidden keys, nested scroll and page viewport", async () => {
  const boxes = new Map<string, DOMRect>([
    ["scroller", rect(100, 100, 500, 300)],
    ['"a"', rect(50, 100, 200, 300)],
    ['"b"', rect(200, 100, 400, 300)],
    ["null", rect(500, 100, 700, 300)],
  ]);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return boxes.get(this.dataset.laneKey ?? this.dataset.testid ?? "") ?? rect(0, 0, 900, 700);
  });
  const { rerender } = render(<Board keys={["b", "a", null]} rendered={["a", "b", null]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('["b","a"]'));
  rerender(<Board keys={[null, "b"]} rendered={["a", "b", null]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('["b"]'));
  boxes.set("null", rect(350, 100, 550, 300));
  fireEvent.scroll(screen.getByTestId("ancestor"));
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('[null,"b"]'));
  boxes.set('"b"', rect(600, 100, 800, 300));
  fireEvent.resize(window);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[null]"));
  boxes.set("scroller", rect(100, -300, 500, -100));
  fireEvent.scroll(window);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[]"));
});

it("renders safely on the server", () => {
  expect(renderToString(<Board keys={["a"]} />)).toContain("[]");
});

it("reacts to visibility changes and does not update after unmount", async () => {
  const { unmount } = render(<Board keys={["a", "b"]} />);
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('["a"]'));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[]"));
  visibility.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe('["a"]'));
  act(() => {
    screen.getByTestId("ancestor").style.display = "none";
  });
  await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("[]"));
  unmount();
  fireEvent.scroll(window);
});
