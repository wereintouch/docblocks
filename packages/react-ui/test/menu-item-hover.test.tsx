// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

function openMenu(key: "@" | "/", withFrame = false) {
  const doc = createDoc({ id: "menu-item-hover", createdAt: "2026-11-06T00:00:00.000Z" });
  if (withFrame) {
    const surface = doc.insertBlock("surface");
    const frame = doc.insertBlock("frame", { title: "Project overview" }, { parent: surface });
    doc.setGeometry(frame, { x: 0, y: 0, w: 300, h: 200 });
  }
  const blockId = doc.insertBlock("paragraph");
  render(
    <EditorProvider
      doc={doc}
      mentionProvider={{
        searchUsers: async () => [{ id: "u1", label: "Alice" }],
        searchDocs: async () => [{ id: "d1", label: "Guidelines" }],
      }}
    >
      <Editor />
    </EditorProvider>
  );
  const page = document.querySelector<HTMLElement>('[data-slot="docblocks/page"]')!;
  page.focus();
  const inner = page.querySelector(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`)!;
  const selection = window.getSelection()!;
  selection.collapse(inner, 0);
  expect(fireEvent.keyDown(page, { key, code: key === "@" ? "Digit2" : "Slash" })).toBe(false);
  return { doc, blockId, page, menu: screen.getByRole("menu") };
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

it("highlights the flat mention result on hover without overriding keyboard navigation within an item", async () => {
  const { doc, blockId, page, menu } = openMenu("@");
  const choices = within(menu);
  const label = await choices.findByText("Guidelines");
  const person = choices.getByRole("menuitem", { name: "Alice" });
  const documentItem = choices.getByRole("menuitem", { name: "Guidelines" });
  expect(person.hasAttribute("data-active")).toBe(true);

  fireEvent.mouseOver(label, { relatedTarget: person });
  expect(documentItem.hasAttribute("data-active")).toBe(true);
  fireEvent.keyDown(page, { key: "ArrowUp", code: "ArrowUp" });
  fireEvent.mouseOver(documentItem, { relatedTarget: label });
  expect(person.hasAttribute("data-active")).toBe(true);
  const heading = choices.getByText("Documents");
  fireEvent.mouseOver(heading, { relatedTarget: documentItem });
  expect(person.hasAttribute("data-active")).toBe(true);

  fireEvent.mouseOver(label, { relatedTarget: heading });
  fireEvent.keyDown(page, { key: "Enter", code: "Enter" });
  expect(doc.getRuns(blockId)).toEqual([{ text: "Guidelines", marks: { mention: { kind: "doc", id: "d1" } } }]);
});

it("clicks a mention result independently of the active keyboard index", async () => {
  const { doc, blockId, menu } = openMenu("@");
  const result = await within(menu).findByRole("menuitem", { name: "Guidelines" });
  expect(result.hasAttribute("data-active")).toBe(false);
  fireEvent.click(result);
  expect(doc.getRuns(blockId)).toEqual([{ text: "Guidelines", marks: { mention: { kind: "doc", id: "d1" } } }]);
});

it("highlights a slash command from its icon and keeps it selected over menu padding", () => {
  const { doc, page, menu } = openMenu("/");
  const commands = within(menu);
  const text = commands.getByRole("menuitem", { name: "Text" });
  const heading = commands.getByRole("menuitem", { name: "Heading 2" });
  fireEvent.mouseOver(heading.querySelector("svg")!, { relatedTarget: text });
  expect(heading.hasAttribute("data-active")).toBe(true);
  fireEvent.mouseOver(menu, { relatedTarget: heading });
  expect(heading.hasAttribute("data-active")).toBe(true);

  fireEvent.keyDown(page, { key: "Enter", code: "Enter" });
  const [first] = doc.getChildren(doc.meta.id);
  expect(doc.getBlock(first!)).toMatchObject({ type: "heading", attrs: { level: 2 } });
});

it("clicks into the frame picker without treating its options as slash commands", () => {
  const { doc, blockId, page, menu } = openMenu("/", true);
  fireEvent.keyDown(page, { key: "ArrowDown", code: "ArrowDown" });
  const commands = within(menu);
  fireEvent.click(commands.getByRole("menuitem", { name: "Frame" }));
  const frame = commands.getByRole("menuitem", { name: "Project overview" });
  const search = commands.getByRole("textbox", { name: "Search frames" });
  fireEvent.mouseOver(frame, { relatedTarget: search });
  fireEvent.keyDown(search, { key: "Escape", code: "Escape" });

  expect(commands.getByRole("menuitem", { name: "Heading 1" }).hasAttribute("data-active")).toBe(true);
  expect(doc.getText(blockId)).toBe("/");
});
