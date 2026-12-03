// The read-only → edit mode's switch (the no-reload's stand): the page's
// per-block surface's handlers must stand armed over the switch — the type's
// commit and the Enter's split stand (the view mode's non-editable inner's
// registration's absence must not outlive the switch). The pane's
// read-mode's open (`?mode=view`) stands the repro: the blocks mount over
// the view's mode, the read → edit's switch must re-arm them.
import { type Browser, type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, openPane } from "./helpers";

const EDITOR_SELECTOR = '[data-slot="docblocks/editor"]';
const MODE_OPTION = (label: string) => `[data-slot="docblocks/doc-header-mode"] button[aria-label="${label}"]`;

/** The pane's doc's text over the block (the __paneDocs' harness stand). */
function textOf(page: Page, blockId: string): Promise<string> {
  return page.evaluate((id) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    return doc.getText(id);
  }, blockId);
}

/** The root's children's count (the blocks' total over the doc). */
function rootChildrenOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    return doc.getChildren(doc.meta.id).length;
  });
}

/** Seed one paragraph with text over the pane's doc. */
async function seedBlock(page: Page, text: string): Promise<string> {
  return page.evaluate((seed) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    let id = "";
    doc.transact(() => {
      id = doc.insertBlock("paragraph");
      doc.insertText(id, 0, seed);
    });
    return id;
  }, text);
}

test("the read-mode's open + the read → edit's switch arms the per-block's input", async ({
  browser,
}: {
  browser: Browser;
}) => {
  const context = await editorContext(browser);
  const page = await context.newPage();
  await openPane(page, "a", "vs-surface-open", {
    url: `/?client=a&syncUrl=${RELAY}/vs-surface-open&mode=view`,
  });
  const editor = page.locator(EDITOR_SELECTOR).first();
  // The pane's open over the view's mode (the read-only's stand).
  await expect(editor).toHaveAttribute("data-readonly", "true");
  const blockId = await seedBlock(page, "Hello world");

  // The switch to the edit's mode (the no-reload's stand).
  await page.click(MODE_OPTION("Edit mode"));
  await expect(editor).not.toHaveAttribute("data-readonly", "true");

  // The type's commit stands over the switch (the per-block's handler's
  // re-arm: the store's text stands the typed letter).
  const inner = page.locator(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`);
  await inner.click();
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  await expect.poll(() => textOf(page, blockId), SETTLE).toBe("Hello worldX");

  // The Enter's split stands the new block (the handler's own stand — the
  // browser's native Enter's phantom's line never lands).
  const before = await rootChildrenOf(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => rootChildrenOf(page), SETTLE).toBe(before + 1);

  // No phantom's node over the seeded block's inner (the native Enter's
  // residue — a div / a br — stands absent).
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const el = document.querySelector<HTMLElement>(
            `[data-block-id="${id}"][data-slot="docblocks/block-content"]`
          );
          if (el === null) return -1;
          return el.querySelectorAll("div, br").length;
        }, blockId),
      SETTLE
    )
    .toBe(0);
  await context.close();
});

test("the read-only's mode stands no write over the engine's residual delivery (the keydown's + input's guard)", async ({
  browser,
}: {
  browser: Browser;
}) => {
  const context = await editorContext(browser);
  const page = await context.newPage();
  await openPane(page, "a", "vs-surface-guard");
  const editor = page.locator(EDITOR_SELECTOR).first();
  const blockId = await seedBlock(page, "Hello world");

  // The live caret over the edit's mode (the engine's session's stand),
  // the switch to the read mode (the no-reload's stand).
  const inner = page.locator(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`);
  await inner.click();
  await page.click(MODE_OPTION("View mode"));
  await expect(editor).toHaveAttribute("data-readonly", "true");
  const rootBefore = await rootChildrenOf(page);

  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  // The engine's residual session's stand over the read-only's mode: a
  // phantom's line over the inner (the native Enter's mutation), a seated
  // selection over it, and the keydown / input's delivery (the browser
  // can stand them over the contenteditable's flip's residue).
  await page.evaluate((id) => {
    const el = document.querySelector<HTMLElement>(`[data-block-id="${id}"][data-slot="docblocks/block-content"]`);
    if (el === null) return;
    const line = document.createElement("div");
    line.textContent = "X";
    el.appendChild(line);
    const selection = window.getSelection();
    if (selection === null) return;
    const range = document.createRange();
    range.selectNodeContents(line);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, blockId);

  // The doc stands untouched (the read-only's mode's write's absence — the
  // phantom's letter never commits, the split never lands).
  expect(await textOf(page, blockId)).toBe("Hello world");
  expect(await rootChildrenOf(page)).toBe(rootBefore);

  // The InvalidSelectionError's absence (the selection view's set over the
  // diverged DOM's offset's stand — the engine's residual's no-write).
  await expect.poll(async () => errors.filter((e) => e.includes("InvalidSelectionError")).length, SETTLE).toBe(0);

  // The heal: the switch back to the edit's mode + the edit's gesture —
  // the rebuild from the store's runs discards the phantom's line, the
  // type's commit stands (the guard's lift over the edit's mode).
  await page.click(MODE_OPTION("Edit mode"));
  await expect(editor).not.toHaveAttribute("data-readonly", "true");
  await inner.click();
  await page.keyboard.press("End");
  await page.keyboard.type("A");
  await expect.poll(() => textOf(page, blockId), SETTLE).toBe("Hello worldA");
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const el = document.querySelector<HTMLElement>(
            `[data-block-id="${id}"][data-slot="docblocks/block-content"]`
          );
          return el === null ? -1 : el.querySelectorAll("div, br").length;
        }, blockId),
      SETTLE
    )
    .toBe(0);
  await context.close();
});

test("the edit → view → edit's round-trip keeps the per-block's input's stand", async ({
  browser,
}: {
  browser: Browser;
}) => {
  const context = await editorContext(browser);
  const page = await context.newPage();
  await openPane(page, "a", "vs-surface-round");
  const editor = page.locator(EDITOR_SELECTOR).first();
  const blockId = await seedBlock(page, "Hello world");

  // The round-trip (the no-reload's stand).
  await page.click(MODE_OPTION("View mode"));
  await expect(editor).toHaveAttribute("data-readonly", "true");
  await page.click(MODE_OPTION("Edit mode"));
  await expect(editor).not.toHaveAttribute("data-readonly", "true");

  const inner = page.locator(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`);
  await inner.click();
  await page.keyboard.press("End");
  await page.keyboard.type("Y");
  await expect.poll(() => textOf(page, blockId), SETTLE).toBe("Hello worldY");

  const before = await rootChildrenOf(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => rootChildrenOf(page), SETTLE).toBe(before + 1);
  await context.close();
});
