// The empty block's hint (the placeholder over the caret's stand): an
// editing affordance — the mode's switch to the view (the read-only's
// stand) must clear it (the stale caret's attribute / the focus must not
// stand the hint over the view).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";

function beforeContentOf(page: Page, emptyId: string): Promise<string> {
  return page
    .locator(`[data-testid="doc-a"] [data-block-id="${emptyId}"][data-slot="docblocks/block-content"]`)
    .evaluate((el) => window.getComputedStyle(el, "::before")?.content ?? "none");
}

test("the empty block's hint stands off over the view mode's switch", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "empty-hint-view-mode");
  try {
    // The lead's block (the page stands no empty-page stand) + the empty
    // paragraph after it.
    const emptyId = await a.evaluate(() => {
      const d = window.__paneDocs?.a ?? null;
      if (d === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      d.transact(() => {
        const lead = d.insertBlock("paragraph");
        d.insertText(lead, 0, "lead text");
        id = d.insertBlock("paragraph");
      });
      return id;
    });
    const inner = a.locator(`[data-testid="doc-a"] [data-block-id="${emptyId}"][data-slot="docblocks/block-content"]`);

    // The caret over the empty block (the edit's mode): the hint stands.
    await inner.click();
    await expect.poll(() => beforeContentOf(a, emptyId), SETTLE).not.toBe("none");

    // The mode's switch: the view (the read-only's stand).
    await a.locator('[data-slot="docblocks/doc-header-mode"] button[aria-label="View mode"]').click();

    // The hint stands off (the editing's affordance over the read-only).
    await expect.poll(() => beforeContentOf(a, emptyId), SETTLE).toBe("none");
  } finally {
    await close();
  }
});
