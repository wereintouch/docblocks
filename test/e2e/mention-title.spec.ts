// The mention chip's display title: the right-click's menu (the doc kind's
// stand over the edit's mode — the read-only's / the user kind's no-menu's
// stand) + the title's popover (the prefill over the chip's display, the
// commit's sync, the reset's stand, the no-write's stands — the Escape /
// the empty / the unchanged), and the atomic deletion's parity over a
// titled chip.
import { expect, test } from "@playwright/test";

import { SETTLE, insertBlockType, twoPanes } from "./helpers";
import { editorOf, typeMentionPhrase } from "./mention-helpers";

const MENU_SELECTOR = '[data-slot="docblocks/mention-title-menu"]';
const POPOVER_SELECTOR = '[data-slot="docblocks/mention-title-popover"]';
const INPUT_SELECTOR = '[data-slot="docblocks/mention-title-input"]';
const APPLY_SELECTOR = '[data-slot="docblocks/mention-title-apply"]';
const RESET_SELECTOR = '[data-slot="docblocks/mention-title-reset"]';

/** Seed a doc kind's mention (the "API Reference"'s pick) over the pane A. */
async function seedDocMention(page: import("@playwright/test").Page): Promise<string> {
  const blockId = await insertBlockType(page, "a", "paragraph");
  await typeMentionPhrase(page, "a", blockId, "@Api");
  const picker = page.locator('[data-slot="docblocks/mention-menu"]');
  await expect.poll(async () => picker.getByText("API Reference").count(), SETTLE).toBe(1);
  await picker.getByText("API Reference").click();
  const chip = editorOf(page, "a").locator('[data-slot="docblocks/mention"]');
  await expect.poll(async () => chip.count(), SETTLE).toBe(1);
  await expect(chip).toHaveText("API Reference");
  return blockId;
}

/** The mention mark's title over the block (the precise stand over the
 * JSON inspector's text — the doc's meta's own "title" field stands no
 * confusion). */
function markTitleOf(page: import("@playwright/test").Page, blockId: string): Promise<string | null> {
  return page.evaluate((id) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    const block = doc.getBlock(id);
    if (block === null || block === undefined || !("content" in block)) return null;
    const run = block.content?.find((r) => r.marks.mention !== undefined);
    const mention = run?.marks.mention as { title?: string } | undefined;
    return mention?.title ?? null;
  }, blockId);
}

test("the right-click's menu opens the title's editor: the commit + the sync + the reset", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "mention-title");
  const blockId = await seedDocMention(a);
  const chip = editorOf(a, "a").locator('[data-slot="docblocks/mention"]');

  // The right-click's menu (the doc kind's stand over the edit's mode).
  await chip.click({ button: "right" });
  const menu = a.locator(MENU_SELECTOR);
  await expect.poll(async () => menu.isVisible(), SETTLE).toBe(true);

  // The item's open: the popover over the prefill (the chip's current's
  // display — the consumer's live label).
  await menu.getByText("Change title").click();
  const popover = a.locator(POPOVER_SELECTOR);
  const input = a.locator(INPUT_SELECTOR);
  await expect.poll(async () => popover.isVisible(), SETTLE).toBe(true);
  await expect(input).toHaveValue("API Reference");

  // The commit (the type over the prefill's selection + the Enter's stand).
  await input.fill("Design Docs");
  await a.keyboard.press("Enter");
  await expect.poll(async () => popover.isVisible(), SETTLE).toBe(false);

  // The display stands the user-set title (the override's stand over the
  // live label), the data carries it (the mark's attribute), and pane B
  // stands the same display over the sync.
  await expect(chip).toHaveText("Design Docs");
  await expect(chip).toHaveAttribute("data-mention-title", "Design Docs");
  await expect.poll(async () => markTitleOf(a, blockId), SETTLE).toBe("Design Docs");
  const chipB = editorOf(b, "b").locator('[data-slot="docblocks/mention"]');
  await expect.poll(async () => chipB.count(), SETTLE).toBe(1);
  await expect(chipB).toHaveText("Design Docs");

  // The run's text stands untouched (the logical text's source — the
  // title never feeds the data).
  const text = await a.evaluate((id) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    return doc.getText(id);
  }, blockId);
  expect(text).toBe("API Reference");

  // The reset (the circular arrow's stand): the title's removal — the
  // display falls back to the consumer's live resolution, the JSON's
  // attribute stands gone.
  await chip.click({ button: "right" });
  await a.locator(MENU_SELECTOR).getByText("Change title").click();
  await expect.poll(async () => a.locator(RESET_SELECTOR).isVisible(), SETTLE).toBe(true);
  await a.locator(RESET_SELECTOR).click();
  await expect(chip).toHaveText("API Reference");
  await expect(chip).not.toHaveAttribute("data-mention-title");
  await expect.poll(async () => markTitleOf(a, blockId), SETTLE).toBe(null);

  await close();
});

test("the title's editor stands the no-write's stands (the Escape / the empty / the unchanged)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "mention-title-nowrite");
  const blockId = await seedDocMention(a);
  const chip = editorOf(a, "a").locator('[data-slot="docblocks/mention"]');
  const input = a.locator(INPUT_SELECTOR);

  // The Escape's stand: the popover's close, the document stands untouched.
  await chip.click({ button: "right" });
  await a.locator(MENU_SELECTOR).getByText("Change title").click();
  await expect.poll(async () => input.isVisible(), SETTLE).toBe(true);
  await input.fill("Escaped");
  await a.keyboard.press("Escape");
  await expect.poll(async () => input.isVisible(), SETTLE).toBe(false);
  await expect(chip).toHaveText("API Reference");
  await expect.poll(async () => markTitleOf(a, blockId), SETTLE).toBe(null);

  // The empty's stand: the commit's button stands disabled (the no-write's
  // stand), and the close (the outside's press) keeps the document.
  await chip.click({ button: "right" });
  await a.locator(MENU_SELECTOR).getByText("Change title").click();
  await expect.poll(async () => input.isVisible(), SETTLE).toBe(true);
  await input.fill("   ");
  await expect(a.locator(APPLY_SELECTOR)).toBeDisabled();
  await a.mouse.click(10, 10);
  await expect.poll(async () => input.isVisible(), SETTLE).toBe(false);
  await expect(chip).toHaveText("API Reference");
  await expect.poll(async () => markTitleOf(a, blockId), SETTLE).toBe(null);

  // The unchanged's stand: the prefill's value stands the commit's
  // disabled (the document stands no version).
  await chip.click({ button: "right" });
  await a.locator(MENU_SELECTOR).getByText("Change title").click();
  await expect.poll(async () => input.isVisible(), SETTLE).toBe(true);
  await expect(input).toHaveValue("API Reference");
  await expect(a.locator(APPLY_SELECTOR)).toBeDisabled();
  await a.keyboard.press("Escape");

  // The document's text stands the seed's stand over every stand.
  const text = await a.evaluate((id) => {
    const doc = window.__paneDocs?.a ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    return doc.getText(id);
  }, blockId);
  expect(text).toBe("API Reference");

  await close();
});

test("the menu stands the doc kind's / the edit's mode's stand (the user kind / the read-only's no-menu)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "mention-title-menu-stand");
  const blockId = await insertBlockType(a, "a", "paragraph");

  // The user kind's chip: the right-click stands no menu (the doc kind's
  // stand only).
  await typeMentionPhrase(a, "a", blockId, "@Ada");
  const picker = a.locator('[data-slot="docblocks/mention-menu"]');
  await expect.poll(async () => picker.getByText("Ada Lovelace").count(), SETTLE).toBe(1);
  await picker.getByText("Ada Lovelace").click();
  const userChip = editorOf(a, "a").locator('[data-slot="docblocks/mention"]');
  await expect.poll(async () => userChip.count(), SETTLE).toBe(1);
  await userChip.click({ button: "right" });
  await expect(a.locator(MENU_SELECTOR)).toHaveCount(0);

  // The doc kind's chip over the read-only's mode: the menu stands no open
  // (the edit's mode's stand — the native's menu's stand).
  const docBlockId = await insertBlockType(a, "a", "paragraph");
  await typeMentionPhrase(a, "a", docBlockId, "@Api");
  const picker2 = a.locator('[data-slot="docblocks/mention-menu"]');
  await expect.poll(async () => picker2.getByText("API Reference").count(), SETTLE).toBe(1);
  await picker2.getByText("API Reference").click();
  const docChip = editorOf(a, "a").locator('[data-slot="docblocks/mention"]').last();
  await expect.poll(async () => docChip.count(), SETTLE).toBe(1);
  await docChip.click({ button: "right" });
  await expect(a.locator(MENU_SELECTOR)).toBeVisible();
  await a.keyboard.press("Escape");

  const modeButton = a.locator('[data-slot="docblocks/doc-header-mode"] button[aria-label="View mode"]');
  await modeButton.click();
  await expect(editorOf(a, "a")).toHaveAttribute("data-readonly", "true");
  await docChip.click({ button: "right" });
  await expect(a.locator(MENU_SELECTOR)).toHaveCount(0);

  await close();
});

test("the Backspace over the titled chip's boundary removes the run atomically (the deletion's parity)", async ({
  browser,
}: {
  browser: import("@playwright/test").Browser;
}) => {
  const { a, close } = await twoPanes(browser, "mention-title-delete");
  const blockId = await seedDocMention(a);
  const chip = editorOf(a, "a").locator('[data-slot="docblocks/mention"]');

  // The title's set (the deletion's stand over a titled chip).
  await chip.click({ button: "right" });
  await a.locator(MENU_SELECTOR).getByText("Change title").click();
  await a.locator(INPUT_SELECTOR).fill("Design Docs");
  await a.keyboard.press("Enter");
  await expect(chip).toHaveText("Design Docs");

  // The caret's seat over the chip's end (the inner's right edge's press —
  // the chip's island takes no focus of its own, the end's text position
  // stands the seat) + the Backspace: the whole run stands gone (the
  // atomic's deletion — the title's set never splits the island).
  const inner = editorOf(a, "a").locator(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`);
  const box = (await inner.boundingBox()) ?? undefined;
  if (box === undefined) throw new Error("the inner's box is not measurable");
  await inner.click({ position: { x: box.width - 2, y: box.height / 2 } });
  await a.keyboard.press("End");
  await a.keyboard.press("Backspace");
  await expect
    .poll(
      async () =>
        a.evaluate((id) => {
          const doc = window.__paneDocs?.a ?? null;
          if (doc === null) throw new Error("the pane's doc is not mounted");
          return doc.getText(id);
        }, blockId),
      SETTLE
    )
    .toBe("");
  await expect(editorOf(a, "a").locator('[data-slot="docblocks/mention"]')).toHaveCount(0);

  await close();
});
