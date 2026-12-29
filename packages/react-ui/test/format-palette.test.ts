// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { childrenOf, renderDoc, selectAcross } from "./cross-selection.helpers";

function selectText(cross = false) {
  const doc = renderDoc((d) => {
    d.insertText(d.insertBlock("paragraph"), 0, "first");
    if (cross) d.insertText(d.insertBlock("paragraph"), 0, "second");
  });
  const [first, second] = childrenOf(doc);
  act(() => selectAcross(first!, 0, second ?? first!, 5));
  return { doc, id: first!, bar: document.querySelector<HTMLElement>('[data-slot="docblocks/format-toolbar"]')! };
}

function expectPin(bar: HTMLElement, name: string, color: string | null) {
  const button = within(bar).getByRole("button", { name });
  expect(button.getAttribute("aria-pressed")).toBe(String(color !== null));
  expect(button.classList.contains("bg-accent")).toBe(color !== null);
  const chip = button.querySelector<HTMLElement>('[data-slot="docblocks/color-chip"]')!;
  expect(chip.style.backgroundColor).toBe(color ?? "");
  expect(chip.querySelector("svg") !== null).toBe(color === null);
}

it("shows only the colors applied to the selection, independently for text and background", () => {
  const { doc, id, bar } = selectText();
  expectPin(bar, "Background", null);
  expectPin(bar, "Text color", null);

  act(() => doc.setMark(id, 0, 5, { type: "highlight", value: "#ff0000" }));
  expectPin(bar, "Background", "rgb(255, 0, 0)");
  expectPin(bar, "Text color", null);

  act(() => doc.setMark(id, 0, 5, { type: "color", value: "#0000ff" }));
  expectPin(bar, "Background", "rgb(255, 0, 0)");
  expectPin(bar, "Text color", "rgb(0, 0, 255)");

  act(() => doc.unsetMark(id, 0, 5, "highlight"));
  expectPin(bar, "Background", null);
  expectPin(bar, "Text color", "rgb(0, 0, 255)");
});

it("shows no selected swatch for mixed text colors without hiding a uniform background", () => {
  const { doc, id, bar } = selectText();
  act(() => {
    doc.setMark(id, 0, 5, { type: "highlight", value: "#ff0000" });
    doc.setMark(id, 0, 2, { type: "color", value: "#0000ff" });
  });
  expectPin(bar, "Background", "rgb(255, 0, 0)");
  expectPin(bar, "Text color", null);
  fireEvent.click(within(bar).getByRole("button", { name: "Text color" }));
  const palette = screen.getByRole("dialog", { name: "Text color" });
  expect(palette.querySelector('[aria-pressed="true"]')).toBeNull();
});

it("updates both pins when marks change without moving a cross-block selection", () => {
  const { doc, id, bar } = selectText(true);
  const end = childrenOf(doc)[1]!;
  act(() => {
    doc.setMark(id, 0, 5, { type: "highlight", value: "#ff0000" });
    doc.setMark(end, 0, 5, { type: "highlight", value: "#ff0000" });
    doc.setMark(end, 0, 5, { type: "color", value: "#0000ff" });
  });
  expectPin(bar, "Background", "rgb(255, 0, 0)");
  expectPin(bar, "Text color", null);
  act(() => doc.setMark(id, 0, 5, { type: "color", value: "#0000ff" }));
  expectPin(bar, "Text color", "rgb(0, 0, 255)");
  act(() => doc.unsetMark(end, 0, 5, "highlight"));
  expectPin(bar, "Background", null);
  expectPin(bar, "Text color", "rgb(0, 0, 255)");

  fireEvent.click(within(bar).getByRole("button", { name: "Background" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset color" }));
  expect(doc.getBlock(id)).toMatchObject({ content: [{ text: "first", marks: { color: { value: "#0000ff" } } }] });
  expect(doc.getBlock(id)).not.toHaveProperty("content.0.marks.highlight");
  expectPin(bar, "Text color", "rgb(0, 0, 255)");
});

it("allows clearing a highlight without a color value", () => {
  const { doc, id, bar } = selectText();
  act(() => doc.setMark(id, 0, 5, { type: "highlight" }));
  expectPin(bar, "Background", null);
  fireEvent.click(within(bar).getByRole("button", { name: "Background" }));
  const reset = screen.getByRole("button", { name: "Reset color" });
  expect(reset.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(reset);
  expect(doc.getBlock(id)).not.toHaveProperty("content.0.marks.highlight");
});

it.each([false, true])("resetting an absent background leaves the document unchanged (cross-block: %s)", (cross) => {
  const { doc, bar } = selectText(cross);
  const changed = vi.fn();
  doc.onChange(changed);
  fireEvent.click(bar.querySelector('[data-target="highlight"]')!);
  const reset = screen.getByRole("button", { name: "Reset color" });
  expect(reset.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(reset);
  expect(changed).not.toHaveBeenCalled();
});
