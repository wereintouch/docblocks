// Enter over a NON-EMPTY line of a multi-line paragraph: the gesture is the soft line break (the Shift+Enter's parity)
// — the block stands one, the text after the caret moves to the new line.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";

function inners(page: Page, client: "a" | "b") {
  return page.locator(`[data-testid="doc-${client}"] [data-slot="docblocks/block-content"]`);
}

test("Enter in the middle of a line of a multi-line paragraph is a soft break", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "paragraph-enter-multiline-mid");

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

  // The caret to the middle of the second line: the end, one line up
  // (the end of "beta"), one step left (between "t" and "a" — "bet|a").
  const inner = inners(a, "a").nth(1);
  await inner.click();
  await a.keyboard.press("Control+End");
  await a.keyboard.press("ArrowUp");
  await a.keyboard.press("ArrowLeft");
  await a.keyboard.press("Enter");

  // The block stands one: the soft break at the caret, the text after the
  // caret moves to the new line.
  await expect(inners(a, "a")).toHaveCount(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbet\na\ngamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners);

  // One undo step restores the single multi-line block.
  await inners(a, "a").nth(1).click();
  await a.keyboard.press("Control+z");
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbeta\ngamma");

  await close();
});

test("Enter after a CLICK in the middle of a line of a multi-line paragraph is a soft break", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "paragraph-enter-multiline-click");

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

  // The caret by a mouse click into the middle of the second line (the
  // point over the second character of "beta" — "be|ta"): the range's
  // client rect over the text node's position.
  const point = await a.evaluate(() => {
    const inners = Array.from(document.querySelectorAll('[data-testid="doc-a"] [data-slot="docblocks/block-content"]'));
    for (const inner of inners) {
      const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.nodeValue?.includes("beta") === true) {
          const index = (node.nodeValue ?? "").indexOf("beta");
          const range = document.createRange();
          range.setStart(node, index + 2);
          range.collapse(true);
          const rect = range.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }
      }
    }
    throw new Error("the text node over 'beta' was not found");
  });
  await a.mouse.click(point.x, point.y);
  await a.keyboard.press("Enter");

  // The block stands one: the soft break at the clicked caret.
  await expect(inners(a, "a")).toHaveCount(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbe\nta\ngamma");

  await close();
});

test("Enter at the end of a line of a multi-line paragraph is a soft break (no ghost block)", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "paragraph-enter-multiline-end");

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
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\nbeta\ngamma");
  const beforeInners = await inners(a, "a").count();

  // The caret at the END of the first line (after "alpha", before the soft
  // break): the home, then the end of the line. The block stands one (the
  // former stand left the break as the tail's ghost line — the new stand
  // inserts the break at the caret).
  const inner = inners(a, "a").nth(1);
  await inner.click();
  await a.keyboard.press("Control+Home");
  await a.keyboard.press("End");
  await a.keyboard.press("Enter");

  await expect(inners(a, "a")).toHaveCount(beforeInners);
  await expect
    .poll(async () => a.evaluate((id) => window.__paneDocs?.a?.getText(id), block), SETTLE)
    .toBe("alpha\n\nbeta\ngamma");
  await expect.poll(async () => inners(b, "b").count(), SETTLE).toBe(beforeInners);

  // The repeat (the caret now stands on the empty line) materializes the
  // line: the before / the empty caret block / the after.
  await a.keyboard.press("Enter");
  await expect(inners(a, "a")).toHaveCount(beforeInners + 2);
  await expect(inners(a, "a").nth(1)).toHaveText("alpha");
  await expect(inners(a, "a").nth(2)).toHaveText("");
  await expect(inners(a, "a").nth(3)).toHaveText("beta\ngamma");

  await close();
});
