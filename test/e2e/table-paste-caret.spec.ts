import { expect, test } from "@playwright/test";

import { SETTLE, caretIn, pasteFromClipboard, seedClipboardPayload, twoPanes } from "./helpers";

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

for (const [pasted, neighbor, suffix] of [
  ["table", "divider", ""],
  ["table", "paragraph", "tail"],
  ["divider", "divider", ""],
  ["divider", "paragraph", "tail"],
  ["table", "code", ""],
] as const) {
  test(`typing after a pasted ${pasted} stays before the following ${neighbor}`, async ({ browser }) => {
    const { a, close } = await twoPanes(browser, `paste-${pasted}-before-${neighbor}`, {
      permissions: ["clipboard-read", "clipboard-write"],
    });
    try {
      await a.evaluate((type) => {
        const doc = window.__paneDocs!.a!;
        doc.transact(() => {
          if (type === "divider") doc.insertBlock("divider");
          if (type === "code") doc.insertBlock("code", { language: "mermaid", mermaidMode: "preview" });
          doc.insertText(doc.insertBlock("paragraph"), 0, "neighbor");
        });
      }, neighbor);
      const inner = a.locator('[data-testid="doc-a"] [data-slot="docblocks/block-content"]').first();
      await inner.click();
      await a.keyboard.type(`before${suffix}`);
      for (let i = 0; i < suffix.length; i++) await a.keyboard.press("ArrowLeft");
      await seedClipboardPayload(a, { html: pasted === "table" ? TABLE : "<hr>" });
      await pasteFromClipboard(a);
      await expect
        .poll(async () => {
          const id = await a.evaluate(() => {
            const doc = window.__paneDocs!.a!;
            return doc.getChildren(doc.meta.id)[2];
          });
          return caretIn(a, `[data-block-id="${id}"][data-slot="docblocks/block-content"]`);
        })
        .toBe(true);
      await a.keyboard.type("!");
      await expect
        .poll(() =>
          a.evaluate(() => {
            const doc = window.__paneDocs!.a!;
            return doc.getChildren(doc.meta.id).map((id) => [doc.getBlock(id)?.type, doc.getText(id)]);
          })
        )
        .toEqual([
          ["paragraph", "before"],
          [pasted, ""],
          ["paragraph", `!${suffix}`],
          ...(neighbor === "paragraph" ? [] : [[neighbor, ""]]),
          ["paragraph", "neighbor"],
        ]);
    } finally {
      await close();
    }
  });
}
