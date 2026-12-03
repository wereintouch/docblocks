// The undo over the slash apply's focus gap: the keyboard scope stands on the editor's
// root, so the back-to-back Ctrl+Z over the apply's store rebuild still undoes.
import { type Browser, type Page, expect, test } from "@playwright/test";

import { RELAY, editorContext } from "./helpers";

/**
 * A unique room per test: the relay keeps rooms for the dev server's
 * lifetime, so a fixed name would accumulate the content of failed attempts
 * across runs.
 */
async function openPanes(browser: Browser, seed: string): Promise<{ a: Page; b: Page; close: () => Promise<void> }> {
  const room = `${seed}-${Math.random().toString(36).slice(2, 8)}`;
  const contextA = await editorContext(browser);
  const contextB = await editorContext(browser);
  const a = await contextA.newPage();
  const b = await contextB.newPage();
  await a.goto(`/?client=a&syncUrl=${RELAY}/${room}`);
  await expect(a.getByTestId("status-a")).toHaveText("connected");
  await b.goto(`/?client=b&syncUrl=${RELAY}/${room}`);
  await expect(b.getByTestId("status-b")).toHaveText("connected");
  return {
    a,
    b,
    close: async () => {
      await contextA.close();
      await contextB.close();
    },
  };
}

function menu(page: Page) {
  return page.locator('[data-slot="docblocks/slash-menu"]');
}

test("an undo inside the apply's focus gap still undoes (the keyboard scope stands on the root)", async ({
  browser,
}) => {
  const { a, close } = await openPanes(browser, "slash-gap-undo");
  const seedId = await a.evaluate(() => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) return null;
    return doc.insertBlock("paragraph");
  });
  expect(seedId).not.toBeNull();
  const target = a.locator(`[data-block-id="${seedId}"] [data-slot="docblocks/block-content"]`);
  await target.click();

  await a.keyboard.type("/head");
  await expect(menu(a)).toBeVisible();

  // The ArrowDown + Enter (the apply) and the Ctrl+Z (the undo) are
  // dispatched back to back in one evaluate: the store rebuild's rAF
  // caret re-seating has not run, so the undo lands inside the focus gap
  // (the focused inner unmounts in the rebuild; the focus stands on the
  // editor root until the re-seat). The apply's sync flush runs inside
  // the first dispatch, so the gap is live when the second dispatch lands.
  const result = await a.evaluate((id) => {
    if (id === null) return null;
    const inner = document.querySelector(`[data-block-id="${id}"][data-slot="docblocks/block-content"]`);
    if (inner === null) return null;
    inner.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    inner.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const undoTarget = document.activeElement;
    if (undoTarget === null) return null;
    undoTarget.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })
    );
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) return null;
    const children = doc.getChildren(doc.meta.id);
    return {
      // the replace inserted the heading and removed the seed: the undo
      // removes the heading and restores the seed — a net one-block drop
      seedRestored: children.includes(id),
      seedText: children.includes(id) ? doc.getText(id) : "GONE",
      headingStands: children.some((cid) => doc.getBlock(cid)?.type === "heading"),
    };
  }, seedId);
  // The seed stands again with the phrase; the converted heading is gone.
  expect(result?.seedRestored).toBe(true);
  expect(result?.seedText).toBe("/head");
  expect(result?.headingStands).toBe(false);
  await close();
});
