import { type Locator, type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, expectStays, openPane } from "./helpers";

const slot = (name: string) => `[data-slot='docblocks/${name}']`;

async function openDemo(page: Page) {
  const room = `db-views-${crypto.randomUUID()}`;
  await openPane(page, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&views=1` });
  let seed: { tableId: string; titleId: string; countId: string } | null = null;
  await expect
    .poll(async () => {
      seed = await page.evaluate(async () => {
        const bridge = window.__bridge;
        if (!bridge) return null;
        const demo = (await bridge.listTables()).find(({ name }) => name === "Demo");
        if (!demo) return null;
        const snapshot = await bridge.snapshotTable(demo.id, {});
        const title = snapshot.columns.find(({ name }) => name === "Title");
        const count = snapshot.columns.find(({ name }) => name === "Count");
        if (!title || !count || snapshot.page.rows.length !== 3) return null;
        return { tableId: demo.id, titleId: title.id, countId: count.id };
      });
      return seed;
    }, SETTLE)
    .not.toBeNull();
  const ids = await page.evaluate((tableId) => {
    const doc = window.__paneDocs!.a!;
    return [doc.insertBlock("database", { tableId }), doc.insertBlock("database", { tableId })];
  }, seed!.tableId);
  const blocks = ids.map((id) => page.locator(`[data-block-id='${id}']`));
  for (const block of blocks) await expect(block.locator(slot("database-view-select"))).toBeVisible(SETTLE);
  return { ...seed!, first: blocks[0]!, second: blocks[1]! };
}

async function listViews(page: Page, tableId: string) {
  return page.evaluate(async (id) => {
    const bridge = await window.__bridge!.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
    return bridge.extensions!.views!.listViews(id);
  }, tableId);
}

async function sortDescending(page: Page, block: Locator, columnId: string) {
  await block.locator(slot("database-sort")).click();
  const popover = page.locator("[data-slot='popover-content']", { has: page.locator(slot("sort-builder")) });
  await popover.locator(slot("sort-add")).click();
  const row = popover.locator(slot("sort-row")).first();
  await row.locator(slot("sort-column")).click();
  await page.locator(`${slot("sort-column-option")}[data-column-id='${columnId}']`).click();
  await row.locator(slot("sort-direction")).click();
  await popover.locator(slot("sort-apply")).click();
}

test("personal views are shared between embeds without document or last-selection writes", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, tableId, titleId, countId } = await openDemo(page);
    const firstSelect = first.locator(slot("database-view-select"));
    const secondSelect = second.locator(slot("database-view-select"));
    const before = await listViews(page, tableId);
    expect(before.personal).toHaveLength(0);
    expect(before.lastPersonalOrCommonId).toBe(before.common.id);
    const docBefore = await page.evaluate(() => {
      const doc = window.__paneDocs!.a!;
      const counter = { updates: 0 };
      (window as unknown as { viewTestCounter: typeof counter }).viewTestCounter = counter;
      doc.onChange(() => counter.updates++);
      return doc.toJSON();
    });

    await first.locator(slot("database-view-copy")).click();
    const copyForm = page.locator(slot("database-view-copy-form"));
    await copyForm.locator("input").fill("Personal view");
    await copyForm.locator("button[type='submit']").click();
    await expect(copyForm).toBeHidden(SETTLE);
    await expect.poll(async () => (await listViews(page, tableId)).personal.length, SETTLE).toBe(1);
    const created = (await listViews(page, tableId)).personal[0]!;
    await expect(firstSelect).toHaveText(created.name, SETTLE);
    await expect(secondSelect).toHaveText(before.common.name);

    await sortDescending(page, first, countId);
    const firstTitles = first.locator(`${slot("database-cell")}[data-column-id='${titleId}']`);
    const secondTitles = second.locator(`${slot("database-cell")}[data-column-id='${titleId}']`);
    await expect(firstTitles).toHaveText(["Third task", "Second task", "First task"], SETTLE);
    await first.locator(slot("database-filter")).click();
    const filter = page.locator("[data-slot='popover-content']", { has: page.locator(slot("filter-builder")) });
    await filter.locator(slot("filter-add-condition")).first().click();
    const condition = filter.locator(slot("filter-condition")).first();
    await condition.locator(slot("filter-column")).click();
    await page.locator(`${slot("filter-column-option")}[data-column-id='${titleId}']`).click();
    await condition.locator(slot("filter-operator")).click();
    await page.locator(`${slot("filter-operator-option")}[data-operator='is']`).click();
    await condition.locator(slot("filter-value")).fill("Second task");
    await filter.locator(slot("filter-apply")).click();
    await expect(firstTitles).toHaveText(["Second task"], SETTLE);
    await expect(first.locator(slot("database-view-dirty"))).toBeVisible();
    await first.locator(slot("database-view-save")).click();
    await expect(first.locator(slot("database-view-dirty"))).toBeHidden(SETTLE);
    await expect
      .poll(async () => (await listViews(page, tableId)).personal[0]?.config.sort, SETTLE)
      .toEqual([{ fieldId: countId, direction: "desc" }]);
    await secondSelect.click();
    await page.getByRole("option", { name: created.name, exact: true }).click();
    await expect(secondTitles).toHaveText(["Second task"], SETTLE);
    await expectStays(async () => {
      expect((await listViews(page, tableId)).lastPersonalOrCommonId).toBe(before.common.id);
      expect(await page.evaluate(() => window.__paneDocs!.a!.toJSON())).toEqual(docBefore);
      expect(
        await page.evaluate(
          () => (window as unknown as { viewTestCounter: { updates: number } }).viewTestCounter.updates
        )
      ).toBe(0);
    });

    await first.locator(slot("database-view-delete")).click();
    await first.locator(slot("database-view-delete-confirm")).locator("button").first().click();
    await expect(firstSelect).toHaveText(before.common.name, SETTLE);
    await expect(secondSelect).toHaveText(before.common.name, SETTLE);
    await expect(secondTitles).toHaveText(["First task", "Second task", "Third task"], SETTLE);
    await expectStays(async () => {
      const list = await listViews(page, tableId);
      expect(list.personal).toHaveLength(0);
      expect(list.lastPersonalOrCommonId).toBe(before.common.id);
      expect(
        await page.evaluate(
          () => (window as unknown as { viewTestCounter: { updates: number } }).viewTestCounter.updates
        )
      ).toBe(0);
    });
  } finally {
    await context.close();
  }
});

test("switch confirmation is modal and Escape keeps the unsaved draft", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, tableId } = await openDemo(page);
    await first.locator(slot("database-view-copy")).click();
    const form = page.locator(slot("database-view-copy-form"));
    await form.locator("input").fill("Personal view");
    await form.locator("button[type='submit']").click();
    await expect(form).toBeHidden(SETTLE);
    const before = await listViews(page, tableId);
    await first.locator(slot("database-view-name")).fill("Unsaved name");
    const bar = first.locator(slot("database-view-bar"));
    const height = (await bar.boundingBox())!.height;
    await first.locator(slot("database-view-select")).click();
    await page.getByRole("option", { name: before.common.name, exact: true }).click();
    const dialog = page.locator(slot("database-view-switch"));
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
    expect((await bar.boundingBox())!.height).toBe(height);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(first.locator(slot("database-view-name"))).toHaveValue("Unsaved name");
    await expectStays(async () => expect(await listViews(page, tableId)).toEqual(before));
    await first.locator(slot("database-view-select")).click();
    await page.getByRole("option", { name: before.common.name, exact: true }).click();
    await dialog.getByRole("button", { name: "Discard and switch" }).click();
    await expect(first.locator(slot("database-view-select"))).toHaveText(before.common.name, SETTLE);
  } finally {
    await context.close();
  }
});

test("a remote save preserves a dirty draft and exposes conflict recovery", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, tableId } = await openDemo(page);
    await first.locator(slot("database-view-copy")).click();
    const form = page.locator(slot("database-view-copy-form"));
    await form.locator("input").fill("Shared personal");
    await form.locator("button[type='submit']").click();
    await expect.poll(async () => (await listViews(page, tableId)).personal.length, SETTLE).toBe(1);
    await second.locator(slot("database-view-select")).click();
    await page.getByRole("option", { name: "Shared personal", exact: true }).click();
    await first.locator(slot("database-view-name")).fill("Local draft");
    await second.locator(slot("database-view-name")).fill("Saved remotely");
    await second.locator(slot("database-view-save")).click();
    await expect(first.locator(slot("database-view-conflict"))).toBeVisible(SETTLE);
    await expect(first.locator(slot("database-view-name"))).toHaveValue("Local draft");
    await expect(first.locator(slot("database-view-save"))).toBeDisabled();
    await first.locator(slot("database-view-conflict")).locator("button").click();
    await expect(first.locator(slot("database-view-name"))).toHaveValue("Saved remotely", SETTLE);
    await expect(first.locator(slot("database-view-conflict"))).toBeHidden();
  } finally {
    await context.close();
  }
});
