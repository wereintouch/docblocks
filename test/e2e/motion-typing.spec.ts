import { expect, test } from "@playwright/test";

import { expectStays, openPane, rowsSettled } from "./helpers";

test("typing in a paragraph does not measure sibling rows for reorder", async ({ page }) => {
  await openPane(page, "a", `typing-geometry-${crypto.randomUUID()}`);
  const rows = page.getByTestId("doc-a").locator('[data-slot="docblocks/row"]');
  await expect(rows).toHaveCount(1);
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    doc.transact(() => {
      for (let i = 0; i < 40; i++) doc.insertBlock("paragraph");
    });
  });
  await expect(rows).toHaveCount(41);
  await rowsSettled(page);
  const paragraph = rows.nth(20).locator('[data-slot="docblocks/block-content"]');
  await paragraph.click();
  await expect(paragraph).toHaveAttribute("data-caret-inside", "");

  const probe = await paragraph.evaluateHandle((inner) => {
    let reads = 0;
    for (const row of inner.closest('[data-slot="docblocks/rows"]')!.children) {
      if (row.contains(inner)) continue;
      const rect = row.getBoundingClientRect.bind(row);
      row.getBoundingClientRect = () => {
        reads++;
        return rect();
      };
    }
    return () => reads;
  });
  await page.keyboard.type("abc");
  await expect(paragraph).toHaveText("abc");
  expect(
    await paragraph.evaluate((el) => {
      const selection = window.getSelection();
      return selection?.isCollapsed && el.contains(selection.focusNode) ? selection.focusOffset : null;
    })
  ).toBe(3);
  await expectStays(async () => expect(await probe.evaluate((reads) => reads())).toBe(0));
});
