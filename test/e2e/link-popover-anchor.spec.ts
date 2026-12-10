// The link popover's opening over a long article (the consumer's inner
// scroll box): the popover's box stands at the selection from its first
// frame, so the input's focus pulls no scroll — the document keeps the
// reader's position. The commit's write and the Escape's close stand over
// the same open.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, expectStays, openPane, wordModifier } from "./helpers";

const PANE = '[data-testid="doc-a"]';
/** The article's paragraph count (well past the box's height). */
const PARAGRAPH_COUNT = 60;
/** The popover's anchor gap to the selection plus its own height (px). */
const ANCHOR_TOLERANCE_PX = 64;

const room = (): string => `link-anchor-${Math.random().toString(36).slice(2, 8)}`;

/** The seeded article: the paragraphs appended over the harness's seat; the
 *  middle paragraph's id stands the scroll's and the selection's target. */
async function seedArticle(page: Page): Promise<string> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const doc = window.__paneDocs?.a;
          if (!doc) return null;
          const id = doc.getChildren(doc.toJSON().id)[0];
          return id === undefined ? null : doc.getBlock(id)?.type;
        }),
      SETTLE
    )
    .toBe("paragraph");
  return page.evaluate((count) => {
    const doc = window.__paneDocs?.a;
    if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
    const seat = doc.getChildren(doc.toJSON().id)[0];
    if (seat === undefined) throw new Error("the pane's seat paragraph stands absent");
    let after = seat;
    let middle = seat;
    doc.transact(() => {
      for (let index = 0; index < count; index += 1) {
        const id = doc.insertBlock("paragraph", undefined, { after });
        doc.insertText(id, 0, `line ${index} of the article`);
        after = id;
        if (index === Math.floor(count / 2)) middle = id;
      }
    });
    return middle;
  }, PARAGRAPH_COUNT);
}

/** Scroll the pane's own box so the given block stands in its middle. */
async function scrollTo(page: Page, blockId: string): Promise<void> {
  await page.evaluate(
    ({ selector, id }) => {
      const area = document.querySelector<HTMLElement>(selector);
      const block = document.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
      if (area === null || block === null) throw new Error("the pane's box or the block stands absent");
      const offset = block.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop;
      area.scrollTop = Math.max(0, offset - area.clientHeight / 2);
    },
    { selector: PANE, id: blockId }
  );
}

const scrollTop = (page: Page): Promise<number> =>
  page.evaluate((selector) => document.querySelector<HTMLElement>(selector)?.scrollTop ?? -1, PANE);

/** The selection's frame before the open (the reader's own selection). */
interface Frame {
  top: number;
  bottom: number;
}

const selectionFrame = (page: Page): Promise<Frame | null> =>
  page.evaluate(() => {
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });

const popoverFrame = (page: Page): Promise<Frame | null> =>
  page.evaluate(() => {
    const popover = document.querySelector<HTMLElement>('[data-slot="docblocks/link-popover"]');
    if (popover === null) return null;
    const rect = popover.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });

/** The pane's box frame (the visible part of the article). */
const boxFrame = (page: Page): Promise<Frame | null> =>
  page.evaluate((selector) => {
    const box = document.querySelector<HTMLElement>(selector);
    if (box === null) return null;
    const rect = box.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  }, PANE);

/** The last word of the given block (the caret at the line's end + the
 *  word's selection over the modifying keys). */
async function selectLastWord(page: Page, blockId: string): Promise<void> {
  const target = page.locator(`${PANE} [data-block-id="${blockId}"] [data-slot="docblocks/block-content"]`);
  await target.click();
  // The word motion's modifier is the platform's (darwin: Option, the
  // others: Control) — the editor's text editing stands the browser's
  // native word selection there.
  const word = wordModifier();
  await page.keyboard.down(word);
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.up("Shift");
  await page.keyboard.up(word);
  await expect.poll(() => selectionFrame(page)).not.toBeNull();
}

const popover = (page: Page) => page.locator('[data-slot="docblocks/link-popover"]');
const popoverInput = (page: Page) => popover(page).locator("input");

/** The open's gesture (the mod+k over the selection). */
async function openPopover(page: Page): Promise<void> {
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await expect(popover(page)).toBeVisible(SETTLE);
}

test("the popover opens at the selection without scrolling the document", async ({ page }) => {
  await openPane(page, "a", room(), { innerScroll: true });
  const middle = await seedArticle(page);
  await scrollTo(page, middle);

  await selectLastWord(page, middle);
  const selection = await selectionFrame(page);
  const before = await scrollTop(page);
  expect(before, "the box scrolls the article").toBeGreaterThan(0);

  await openPopover(page);

  // The document stands still over the open's whole span (an unfixed focus
  // pull jumps it to the article's end) and the popover stands at the
  // selection inside the box's visible frame.
  await expectStays(async () => expect(await scrollTop(page)).toBe(before));
  const popoverRect = await popoverFrame(page);
  const box = await boxFrame(page);
  expect(popoverRect, "the popover stands").not.toBeNull();
  expect(selection).not.toBeNull();
  expect(box).not.toBeNull();
  expect(popoverRect!.top).toBeGreaterThanOrEqual(box!.top);
  expect(popoverRect!.bottom).toBeLessThanOrEqual(box!.bottom);
  expect(Math.abs(popoverRect!.top - selection!.bottom)).toBeLessThan(ANCHOR_TOLERANCE_PX);
});

test("the popover's commit and the Escape's close stand over the anchored open", async ({ page }) => {
  await openPane(page, "a", room(), { innerScroll: true });
  const middle = await seedArticle(page);
  await scrollTo(page, middle);

  await selectLastWord(page, middle);
  const before = await scrollTop(page);

  // The commit's write over the selection's word.
  await openPopover(page);
  await popoverInput(page).fill("https://example.org/anchor");
  await popoverInput(page).press("Enter");
  await expect(popover(page)).toBeHidden(SETTLE);
  const runs = await page.evaluate((id) => {
    const doc = window.__paneDocs?.a;
    if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
    return doc.getRuns(id);
  }, middle);
  expect(runs.filter((run) => run.marks.link !== undefined).map((run) => run.text)).toEqual(["article"]);

  // The Escape's close over the re-opened popover stands without a write
  // and without a scroll.
  await openPopover(page);
  await popoverInput(page).press("Escape");
  await expect(popover(page)).toBeHidden(SETTLE);
  expect(await scrollTop(page)).toBe(before);
  const after = await page.evaluate((id) => {
    const doc = window.__paneDocs?.a;
    if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
    return doc.getRuns(id);
  }, middle);
  expect(after).toEqual(runs);
});
