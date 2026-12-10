import { expect, test } from "@playwright/test";

import { SETTLE, pasteFromClipboard, seedClipboardPayload, twoPanes } from "./helpers";

const TABLE = '<table><tr><td rowspan="2"><strong>A</strong> plain</td><td>B</td></tr><tr><td>C</td></tr></table>';

test("table paste leaves the focused caret before the marked suffix", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "table-paste-caret", {
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const inner = a.locator('[data-testid="doc-a"] [data-slot="docblocks/block-content"]').first();
    await inner.click();
    await a.keyboard.type("before tail");
    await a.keyboard.press("Shift+Home");
    await a.keyboard.press("ArrowRight");
    for (let i = 0; i < 4; i += 1) await a.keyboard.press("Shift+ArrowLeft");
    await a.keyboard.press("Control+b");
    await a.keyboard.press("ArrowLeft");
    await seedClipboardPayload(a, { html: TABLE });
    await pasteFromClipboard(a);

    await expect
      .poll(
        () =>
          a.evaluate(() => {
            const doc = window.__paneDocs?.a;
            if (doc === undefined || doc === null) return null;
            return doc
              .getChildren(doc.meta.id)
              .map((id) => ({ id, type: doc.getBlock(id)?.type, text: doc.getText(id) }));
          }),
        SETTLE
      )
      .toEqual([
        { id: expect.any(String), type: "paragraph", text: "before " },
        { id: expect.any(String), type: "table", text: "" },
        { id: expect.any(String), type: "paragraph", text: "tail" },
      ]);
    const suffix = await a.evaluate(() => {
      const doc = window.__paneDocs!.a!;
      const id = doc.getChildren(doc.meta.id)[2]!;
      return { id, runs: doc.getRuns(id) };
    });
    expect(suffix.runs).toEqual([{ text: "tail", marks: { bold: true } }]);
    await expect
      .poll(
        () =>
          a.evaluate((id) => {
            const block = document.querySelector(`[data-block-id="${id}"]`);
            const selection = window.getSelection();
            if (
              block === null ||
              selection === null ||
              selection.anchorNode === null ||
              !block.contains(selection.anchorNode)
            )
              return null;
            const range = document.createRange();
            range.selectNodeContents(block);
            range.setEnd(selection.anchorNode, selection.anchorOffset);
            return {
              focused: document.activeElement?.contains(selection.anchorNode) ?? false,
              collapsed: selection.isCollapsed,
              offset: range.toString().length,
            };
          }, suffix.id),
        SETTLE
      )
      .toEqual({ focused: true, collapsed: true, offset: 0 });
  } finally {
    await close();
  }
});
