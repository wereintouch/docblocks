// Enter over a multi-line paragraph: over a
// NON-EMPTY caret line the gesture is the soft line break (the Shift+Enter's
// parity — the block stands one, the text after the caret moves to the new
// line); on an EMPTY line the gesture materializes the line as a block of its
// own (the before / the empty caret block / the after).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";

function inners(page: Page, client: "a" | "b") {
  return page.locator(`[data-testid="doc-${client}"] [data-slot="docblocks/block-content"]`);
}

test("Enter at the start of an internal line is a soft break; the repeat materializes three blocks", async ({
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

  // The first Enter: the caret to the start of the middle line (the end, one
  // line up, the line's start). The caret's line is non-empty, so the
  // gesture is the soft break — the block stands one, the empty line
  // appears above the caret.
  const inner = inners(a, "a").nth(1);
  await inner.click();
  await a.keyboard.press("Control+End");
  await a.keyboard.press("ArrowUp");
  await a.keyboard.press("Home");
  await a.keyboard.press("Enter");

  await expect(inners(a, "a")).toHaveCount(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\n\nbeta\ngamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners);

  // The repeat: the caret stands at the start of the line moved down (the
  // break's parity — the caret lands after the break); one step up stands
  // the caret on the empty line, whose Enter materializes it: the text
  // before keeps the block, the empty line takes the caret as a block of
  // its own, the text after moves to the next block (the breaks consumed,
  // no ghost line in either part).
  await a.keyboard.press("ArrowUp");
  await a.keyboard.press("Enter");

  await expect(inners(a, "a")).toHaveCount(beforeInners + 2);
  await expect(inners(a, "a").nth(1)).toHaveText("alpha");
  await expect(inners(a, "a").nth(2)).toHaveText("");
  await expect(inners(a, "a").nth(3)).toHaveText("beta\ngamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners + 2);

  // Two undo steps restore the single multi-line block.
  await inners(a, "a").nth(2).click();
  await a.keyboard.press("Control+z");
  await a.keyboard.press("Control+z");
  await expect.poll(async () => inners(a, "a").count(), SETTLE).toBe(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbeta\ngamma");

  await close();
});

test("Enter on an empty internal line materializes three blocks (the empty line takes the caret)", async ({
  browser,
}) => {
  const { a, b, close } = await twoPanes(browser, "enter-empty-line");

  // The paragraph with the empty middle line.
  const block = await a.evaluate(() => {
    const d = window.__paneDocs?.a ?? null;
    if (d === null) throw new Error("the pane's doc is not mounted");
    let id = "";
    d.transact(() => {
      id = d.insertBlock("paragraph");
      d.insertText(id, 0, "alpha\n\ngamma");
    });
    return id;
  });
  await expect(inners(a, "a").nth(1)).toHaveText("alpha\n\ngamma");
  const beforeInners = await inners(a, "a").count();

  // The caret to the empty line (the end, one line up — the line above
  // "gamma" is the empty one).
  const inner = inners(a, "a").nth(1);
  await inner.click();
  await a.keyboard.press("Control+End");
  await a.keyboard.press("ArrowUp");
  await a.keyboard.press("Enter");

  // The three blocks: the text before the empty line, the empty line itself
  // (the caret), the text after.
  await expect(inners(a, "a")).toHaveCount(beforeInners + 2);
  await expect(inners(a, "a").nth(1)).toHaveText("alpha");
  await expect(inners(a, "a").nth(2)).toHaveText("");
  await expect(inners(a, "a").nth(3)).toHaveText("gamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners + 2);

  // One undo step restores the single multi-line block.
  await inners(a, "a").nth(2).click();
  await a.keyboard.press("Control+z");
  await expect.poll(async () => inners(a, "a").count(), SETTLE).toBe(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\n\ngamma");

  await close();
});
