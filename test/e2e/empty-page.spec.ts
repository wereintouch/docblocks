// The empty page's input stand: a full-document empty page (the edit mode)
// stands a visible, focusable caret home while the root holds no blocks. The
// arrival stands nothing (no block over the untouched doc); the first gesture
// (the click) materializes the first paragraph — a fresh id (the reserved
// `${docId}-tail` stays free for the trailing-paragraph guarantee) — and the
// first input lands in the real block. The peer's pane stands the same content
// over the wire.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";

/** The pane A's root children as `type[]` from the live doc. */
function rootTypes(page: Page) {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a;
    if (!doc) return null;
    return doc.getChildren(doc.meta.id).map((id) => doc.getBlock(id)?.type ?? null);
  });
}

/** The pane A's first block's text (the caret's target after materialization). */
function firstText(page: Page) {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a;
    if (!doc) return null;
    const first = doc.getChildren(doc.meta.id)[0];
    return first === undefined ? null : doc.getText(first);
  });
}

/** The pane A's first block's id + the reserved tail id's availability. */
function firstIdInfo(page: Page) {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.a;
    if (!doc) return null;
    const first = doc.getChildren(doc.meta.id)[0];
    const reserved = `${doc.meta.id}-tail`;
    return {
      first: first ?? null,
      isReserved: first === reserved,
      tailExists: doc.getBlock(reserved) !== null,
    };
  });
}

/** Empty the pane A's root (the room's starter line stands removed). */
async function emptyRoot(page: Page) {
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    const rootId = doc.meta.id;
    doc.transact(() => {
      for (const id of [...doc.getChildren(rootId)]) doc.removeBlock(id);
    });
  });
}

/** Whether the pane A's DOM caret stands inside a paragraph's block inner. */
function caretInParagraph(page: Page) {
  return page.evaluate(() => {
    const selection = window.getSelection();
    if (selection === null || selection.anchorNode === null) return false;
    const inners = document.querySelectorAll<HTMLElement>(
      '[data-testid="doc-a"] [data-block-type="paragraph"] [data-slot="docblocks/block-content"]'
    );
    for (const inner of inners) if (inner.contains(selection.anchorNode)) return true;
    return false;
  });
}

test("an empty page stands a visible focusable stand; the click + the first input materialize the first paragraph", async ({
  browser,
}) => {
  const { a, b, close } = await twoPanes(browser, "empty-page");
  const docA = a.locator('[data-testid="doc-a"]');

  // Empty the root (the room's starter line stands removed) → the empty page.
  await emptyRoot(a);
  await expect.poll(async () => (await rootTypes(a)) ?? ["x"], SETTLE).toEqual([]);

  // The stand stands (visible, focusable, the placeholder's affordance).
  const stand = docA.locator('[data-slot="docblocks/empty-page"]');
  await expect(stand).toBeVisible();
  await expect(stand).toHaveAttribute("contenteditable", "true");
  // The page holds no row (the stand stands, no block).
  await expect(docA.locator('[data-slot="docblocks/row"]')).toHaveCount(0);

  // The click over the stand materializes the first paragraph.
  await stand.click();
  await expect.poll(async () => (await rootTypes(a)) ?? [], SETTLE).toEqual(["paragraph"]);
  // The stand unmounts (the real block's row stands).
  await expect(stand).toHaveCount(0);
  // The caret's seat is deferred (the materialize's re-seat over a frame): wait
  // until the DOM caret stands inside the paragraph's inner before the input.
  await expect.poll(async () => caretInParagraph(a), SETTLE).toBe(true);

  // The first input lands in the real block.
  await a.keyboard.type("Hello");
  await expect.poll(async () => firstText(a), SETTLE).toBe("Hello");

  // The first paragraph is a fresh id (not the reserved `${docId}-tail` — the
  // trailing-paragraph guarantee's own stand stays free).
  const info = await firstIdInfo(a);
  expect(info, "the first block's id info should be readable").not.toBeNull();
  expect(info!.isReserved).toBe(false);
  expect(info!.tailExists).toBe(false);

  // The peer's pane stands the same content over the wire (the materialized
  // paragraph + the text).
  await expect
    .poll(
      async () =>
        b.evaluate(() => {
          const doc = window.__paneDocs?.b;
          if (!doc) return null;
          const types = doc.getChildren(doc.meta.id).map((id) => doc.getBlock(id)?.type ?? null);
          const first = doc.getChildren(doc.meta.id)[0];
          return { types, text: first === undefined ? null : doc.getText(first) };
        }) ?? null,
      SETTLE
    )
    .toEqual({ types: ["paragraph"], text: "Hello" });

  await close();
});

test("a non-text removal that empties the page stands the stand (not the trailing paragraph)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "empty-page-non-text");
  const docA = a.locator('[data-testid="doc-a"]');

  // The starter line plus a database (a non-text block) at the end.
  await expect(docA.locator('[data-block-type="paragraph"]').first()).toBeVisible();
  await a.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    doc.transact(() => {
      const first = doc.getChildren(doc.meta.id)[0]!;
      doc.insertBlock("database", { tableId: "empty-db" }, { after: first });
    });
  });
  await expect.poll(async () => (await rootTypes(a)) ?? [], SETTLE).toEqual(["paragraph", "database", "paragraph"]);

  // Remove both the starter line and the database → the root stands empty.
  await a.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    const rootId = doc.meta.id;
    doc.transact(() => {
      for (const id of [...doc.getChildren(rootId)]) doc.removeBlock(id);
    });
  });
  // The trailing-paragraph guard stands nothing over the empty page (the
  // arrival's no-write stand); the stand stands in the page.
  await expect.poll(async () => (await rootTypes(a)) ?? ["x"], SETTLE).toEqual([]);
  await expect(docA.locator('[data-slot="docblocks/empty-page"]')).toBeVisible();

  await close();
});
