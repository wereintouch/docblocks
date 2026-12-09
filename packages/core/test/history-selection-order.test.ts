import { expect, it } from "vitest";

import { createDoc, createSelection } from "../src/core";
import type { Selection } from "../src/core";
import { undoManagerOf } from "../src/core/history";

it("notifies each pop once and restores selection after transaction observers on undo and redo", () => {
  const doc = createDoc({ id: "order", generateId: () => "b0" });
  doc.insertBlock("paragraph");
  doc.insertText("b0", 0, "abc");
  const selection = createSelection(doc);
  const caret = (offset: number): Selection => ({
    kind: "text",
    from: { blockId: "b0", offset },
    to: null,
    blocks: ["b0"],
  });
  selection.set(caret(1));
  doc.insertText("b0", 1, "X");
  selection.set(caret(2));

  const events: string[] = [];
  const manager = undoManagerOf(doc.raw);
  manager.on("stack-item-popped", ({ type }) => events.push(`pop:${type}`));
  doc.raw.on("afterTransaction", () => events.push("after"));
  selection.onChange((value) => events.push(`selection:${value.kind === "text" ? value.from.offset : value.kind}`));

  doc.undo();
  expect(events).toEqual(["pop:undo", "selection:1", "after", "selection:1"]);
  expect(selection.get()).toEqual(caret(1));
  events.length = 0;
  doc.redo();
  expect(events).toEqual(["pop:redo", "after", "selection:2"]);
  expect(selection.get()).toEqual(caret(2));
});
