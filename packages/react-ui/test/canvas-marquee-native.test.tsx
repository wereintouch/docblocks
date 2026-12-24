// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CanvasSessionContext } from "../src/canvas/canvas-view/canvas-session-context";
import { marqueePress } from "../src/canvas/canvas-view/canvas-session-press-items";

afterEach(cleanup);

describe("marquee pointer press", () => {
  it.each([false, true])("suppresses native selection and focuses the canvas (shift=%s)", (shiftKey) => {
    const focus = vi.fn();
    const setMarquee = vi.fn();
    const capture = vi.fn();
    const sessionRef = { current: null };
    const ctx = {
      containerRef: { current: { focus } },
      sessionRef,
      viewport: { setMarquee },
    } as unknown as CanvasSessionContext;
    const point = { x: 10, y: 20 };
    const outside = document.createElement("span");
    outside.textContent = "outside selection";
    document.body.append(outside);
    const range = document.createRange();
    range.selectNodeContents(outside);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const view = render(
      <div
        onPointerDown={(event) => marqueePress(ctx, event, point)}
        ref={(element) => {
          if (element) element.setPointerCapture = capture;
        }}
      />
    );
    const event = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, shiftKey });
    fireEvent(view.container.firstElementChild!, event);
    expect(event.defaultPrevented).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    expect(sessionRef.current).toEqual({ kind: "marquee", additive: shiftKey });
    expect(setMarquee).toHaveBeenCalledWith({ start: point, end: point });
    expect(capture).toHaveBeenCalledOnce();
    expect(selection.toString()).toBe("outside selection");
    selection.removeAllRanges();
    outside.remove();
  });
});
