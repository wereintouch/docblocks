// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";
import type { Doc } from "docblocks-core";

import { CanvasLabelControls } from "../src/canvas/label-controls";
import { EditorProvider } from "../src/editor-provider";

afterEach(cleanup);

function mount(doc: Doc, id: string) {
  render(
    <EditorProvider doc={doc}>
      <CanvasLabelControls id={id} />
    </EditorProvider>
  );
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

function select(from: number, to: number, href?: string) {
  fireEvent.click(button("Edit link"));
  const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Select text to link" });
  textarea.setSelectionRange(from, to);
  fireEvent.select(textarea);
  if (href) fireEvent.change(screen.getByRole("textbox", { name: "Link address" }), { target: { value: href } });
}

function shape() {
  const doc = createDoc({ id: "labels" });
  const parent = doc.insertBlock("surface");
  const id = doc.insertBlock(
    "shape",
    {
      variant: "rect",
      text: "hello world",
      textLinks: [{ from: 6, to: 11, href: "/old", text: "world" }],
    },
    { parent }
  );
  mount(doc, id);
  return { doc, id };
}

it("toggles the label bold attribute", () => {
  const { doc, id } = shape();
  fireEvent.click(button("Bold"));
  expect(doc.getBlock(id)).toMatchObject({ attrs: { bold: true } });
});

it("applies and removes a link without losing unrelated ranges", () => {
  const { doc, id } = shape();
  select(0, 5, "example.com");
  fireEvent.click(button("Apply link"));
  expect(doc.getBlock(id)).toMatchObject({
    attrs: {
      textLinks: [
        { from: 0, to: 5, href: "https://example.com", text: "hello" },
        { from: 6, to: 11, href: "/old", text: "world" },
      ],
    },
  });
  select(1, 4);
  fireEvent.click(button("Remove link"));
  expect(doc.getBlock(id)).toMatchObject({
    attrs: {
      textLinks: [
        { from: 0, to: 1, href: "https://example.com", text: "h" },
        { from: 4, to: 5, href: "https://example.com", text: "o" },
        { from: 6, to: 11, href: "/old", text: "world" },
      ],
    },
  });
});

it("does not write a link after the label changes", () => {
  const { doc, id } = shape();
  select(0, 5, "/test");
  act(() => doc.updateBlock(id, { text: "changed" }));
  const before = doc.toJSON();
  fireEvent.click(button("Apply link"));
  expect(doc.toJSON()).toEqual(before);
});

it("rejects unsafe URLs without a write", () => {
  const { doc } = shape();
  const before = doc.toJSON();
  select(0, 5, "javascript:alert(1)");
  fireEvent.click(button("Apply link"));
  expect(screen.getByRole("alert").textContent).toContain("valid address");
  expect(doc.toJSON()).toEqual(before);
});

it("applies and removes canvas text link marks", () => {
  const doc = createDoc({ id: "text" });
  const parent = doc.insertBlock("surface");
  const id = doc.insertBlock("canvas-text", {}, { parent });
  doc.insertText(id, 0, "hello");
  mount(doc, id);
  select(1, 4, "/link");
  fireEvent.click(button("Apply link"));
  let block = doc.getBlock(id);
  expect(block?.type === "canvas-text" && block.content?.find((run) => run.text === "ell")?.marks.link).toEqual({
    href: "/link",
  });
  select(1, 4);
  fireEvent.click(button("Remove link"));
  block = doc.getBlock(id);
  expect(block?.type === "canvas-text" && block.content?.every((run) => run.marks.link === undefined)).toBe(true);
});

it("clamps the group font size and defaults to 16", () => {
  const doc = createDoc({ id: "group" });
  const parent = doc.insertBlock("surface");
  const id = doc.insertBlock("group", { members: [] }, { parent });
  mount(doc, id);
  const input = screen.getByRole<HTMLInputElement>("spinbutton", { name: "Text font size" });
  expect(input.value).toBe("16");
  fireEvent.change(input, { target: { value: "999" } });
  fireEvent.blur(input);
  expect(doc.getBlock(id)).toMatchObject({ attrs: { fontSize: 512 } });
});
