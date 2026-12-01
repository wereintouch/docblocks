// Enter at the start of an internal line (the caret right after a soft line
// break): the plain editor's empty line — the text before the break keeps the
// block, the empty middle takes the caret, the caret's line and below move to
// the next block; the break is consumed (no ghost line in either part).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";

function inners(page: Page, client: "a" | "b") {
  return page.locator(`[data-testid="doc-${client}"] [data-slot="docblocks/block-content"]`);
}

test("Enter at the start of an internal line stands three blocks (the empty middle takes the caret)", async ({
  browser,
}) => {
  const { a, b, close } = await twoPanes(browser, "enter-internal-line");

  // The multi-line paragraph (the soft breaks of an imported stand).
  const block = await a.evaluate(() => {
    const d = window.__paneDocs?.a ?? null;
    if (d === null) throw new Error("the pane's doc is not mounted");
    let id = "";
    d.transact(() => {
      id = d.insertBlock("paragraph");
      d.insertText(id, 0, "alpha\nbeta\ngamma");
    });
    return id;
  });
  await expect(inners(a, "a").nth(1)).toHaveText("alpha\nbeta\ngamma");
  const beforeInners = await inners(a, "a").count();

  // The caret to the start of the middle line: the end, one line up, the
  // line's start.
  const inner = inners(a, "a").nth(1);
  await inner.click();
  await a.keyboard.press("Control+End");
  await a.keyboard.press("ArrowUp");
  await a.keyboard.press("Home");
  await a.keyboard.press("Enter");

  // The three blocks: the text before the break, the empty middle, the
  // caret's line and below (the break itself is consumed).
  await expect(inners(a, "a")).toHaveCount(beforeInners + 2);
  await expect(inners(a, "a").nth(1)).toHaveText("alpha");
  await expect(inners(a, "a").nth(2)).toHaveText("");
  await expect(inners(a, "a").nth(3)).toHaveText("beta\ngamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners + 2);

  // One undo step restores the single multi-line block.
  await inners(a, "a").nth(2).click();
  await a.keyboard.press("Control+z");
  await expect.poll(async () => inners(a, "a").count(), SETTLE).toBe(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbeta\ngamma");

  await close();
});
