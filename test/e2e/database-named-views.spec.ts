import { type Locator, type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, expectStays, openPane } from "./helpers";
import { loadPlayground } from "./helpers/load-playground";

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
  const ids = await page.evaluate(async (tableId) => {
    const bridge = window.__bridge!;
    const projection = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
    const views = projection.extensions!.views!;
    const { common } = await views.listViews(tableId);
    await views.createView(
      tableId,
      { name: "Personal view", config: common.config },
      {
        issuedAt: new Date().toISOString(),
        operationId: crypto.randomUUID(),
      }
    );
    await views.saveView(
      tableId,
      common.id,
      {
        name: common.name,
        expectedRevision: common.revision,
        config: { ...common.config, grid: { ...common.config.grid, rowHeight: "large" } },
      },
      { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
    );
    (window as unknown as { namedViewWrites: string[] }).namedViewWrites = [];
    const open = bridge.openProjection!;
    bridge.openProjection = async function (...args) {
      const handle = await open.apply(this, args);
      const extension = handle.extensions?.views;
      if (!extension) return handle;
      const writes = (window as unknown as { namedViewWrites: string[] }).namedViewWrites;
      return {
        ...handle,
        extensions: {
          ...handle.extensions,
          views: {
            ...extension,
            createView: (...params) => {
              writes.push("create");
              return extension.createView(...params);
            },
            saveView: (...params) => {
              writes.push("save");
              return extension.saveView(...params);
            },
            deleteView: (...params) => {
              writes.push("delete");
              return extension.deleteView(...params);
            },
            setLastView: (...params) => {
              writes.push("last");
              return extension.setLastView(...params);
            },
          },
        },
      };
    };
    const doc = window.__paneDocs!.a!;
    return [doc.insertBlock("database", { tableId }), doc.insertBlock("database", { tableId })];
  }, seed!.tableId);
  const blocks = ids.map((id) => page.locator(`[data-block-id='${id}']`));
  for (const block of blocks) await expect(block.locator(slot("database-view-select"))).toBeVisible(SETTLE);
  return { ...seed!, ids, room, first: blocks[0]!, second: blocks[1]! };
}

async function listViews(page: Page, tableId: string) {
  return page.evaluate(async (id) => {
    const bridge = await window.__bridge!.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
    return bridge.extensions!.views!.listViews(id);
  }, tableId);
}

async function attrs(page: Page, id: string) {
  return page.evaluate((blockId) => window.__paneDocs!.a!.toJSON().blocks[blockId]?.attrs, id);
}

async function selectView(page: Page, scope: Locator, name: string) {
  await scope.locator(slot("database-view-select")).click();
  await page.getByRole("option", { name, exact: true }).click();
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

test("standalone grids restore each named view's saved row height", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    await loadPlayground(page, "/tables?views=1");
    await page.getByTestId("tables-item-name").getByText("Demo", { exact: true }).click();
    const bar = page.locator(slot("database-view-bar"));
    const selector = bar.locator(slot("database-view-select"));
    await expect(selector).toBeVisible(SETTLE);
    const common = await selector.innerText();
    const grid = page.locator(slot("database-table"));
    const track = () => grid.evaluate((table) => parseFloat(getComputedStyle(table).gridAutoRows));
    const pick = async (value: string) => {
      await page.locator(slot("database-row-height")).click();
      await page.locator(`${slot("database-row-height-option")}[data-value='${value}']`).click();
    };
    const normal = await track();
    await pick("medium");
    await expect.poll(track).toBeGreaterThan(normal);
    const medium = await track();
    await page.locator(slot("database-view-copy")).click();
    const form = page.locator(slot("database-view-copy-form"));
    await form.locator("input").fill("Tall rows");
    await form.locator("button[type=submit]").click();
    await expect(selector).toHaveText("Tall rows");
    await expect.poll(track).toBe(medium);
    await pick("large");
    await expect.poll(track).toBeGreaterThan(medium);
    const large = await track();
    await page.locator(slot("database-view-save")).click();
    await expect(page.locator(slot("database-view-dirty"))).toHaveCount(0);
    await selectView(page, bar, common);
    await expect.poll(track).toBe(normal);
    await selectView(page, bar, "Tall rows");
    await expect.poll(track).toBe(large);
  } finally {
    await context.close();
  }
});

test("embedded common view is locked and offers only common and block views", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, tableId } = await openDemo(page);
    const before = await listViews(page, tableId);
    const select = first.locator(slot("database-view-select"));
    await expect(select).toHaveText(before.common.name);
    for (const name of [
      "database-view-copy",
      "database-view-save",
      "database-view-dirty",
      "database-view-name",
      "database-filter",
      "database-row-height",
      "database-sort",
      "board-kanban",
      "board-settings-trigger",
    ]) {
      await expect(first.locator(slot(name))).toHaveCount(0);
    }
    await select.click();
    await expect(page.getByRole("option")).toHaveText([before.common.name, "Block view"]);
    await page.keyboard.press("Escape");
    await expectStays(async () => {
      expect(await listViews(page, tableId)).toEqual(before);
      expect(await page.evaluate(() => (window as unknown as { namedViewWrites: string[] }).namedViewWrites)).toEqual(
        []
      );
    });
  } finally {
    await context.close();
  }
});

test("a block switches between its own row height and the saved common preset", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, tableId, ids } = await openDemo(page);
    const before = await listViews(page, tableId);
    const grid = first.locator(slot("database-table"));
    const track = () => grid.evaluate((table) => parseFloat(getComputedStyle(table).gridAutoRows));
    await expect.poll(track).toBeGreaterThan(32);
    const large = await track();
    await selectView(page, first, "Block view");
    await expect.poll(track).toBe(32);
    await first.locator(slot("database-row-height")).click();
    await page.locator(`${slot("database-row-height-option")}[data-value='medium']`).click();
    await expect.poll(track).toBeGreaterThan(32);
    const medium = await track();
    expect(medium).toBeLessThan(large);
    await selectView(page, first, before.common.name);
    await expect.poll(track).toBe(large);
    await selectView(page, first, "Block view");
    await expect.poll(track).toBe(medium);
    await expectStays(async () => {
      expect(await attrs(page, ids[0]!)).toMatchObject({ rowHeight: "medium" });
      expect(await listViews(page, tableId)).toEqual(before);
    });
  } finally {
    await context.close();
  }
});

test("block sort persists independently and never changes named views", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, ids, room, tableId, titleId, countId } = await openDemo(page);
    const before = await listViews(page, tableId);
    const secondBefore = await attrs(page, ids[1]!);
    await selectView(page, first, "Block view");
    await expect.poll(() => attrs(page, ids[0]!), SETTLE).toMatchObject({ viewSource: "block" });
    await sortDescending(page, first, countId);
    const firstTitles = first.locator(`${slot("database-cell")}[data-column-id='${titleId}']`);
    const secondTitles = second.locator(`${slot("database-cell")}[data-column-id='${titleId}']`);
    await expect(firstTitles).toHaveText(["Third task", "Second task", "First task"], SETTLE);
    await expect(secondTitles).toHaveText(["First task", "Second task", "Third task"], SETTLE);
    await expect
      .poll(() => attrs(page, ids[0]!), SETTLE)
      .toMatchObject({
        viewSource: "block",
        sort: [{ columnId: countId, direction: "desc" }],
      });
    await selectView(page, first, before.common.name);
    await expect(firstTitles).toHaveText(["First task", "Second task", "Third task"], SETTLE);
    await selectView(page, first, "Block view");
    await expect(firstTitles).toHaveText(["Third task", "Second task", "First task"], SETTLE);
    const reopened = await context.newPage();
    await openPane(reopened, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&views=1` });
    await expect
      .poll(() => attrs(reopened, ids[0]!), SETTLE)
      .toMatchObject({
        viewSource: "block",
        sort: [{ columnId: countId, direction: "desc" }],
      });
    const reopenedBlock = reopened.locator(`[data-block-id='${ids[0]}']`);
    await expect(reopenedBlock.locator(slot("database-view-select"))).toHaveText("Block view", SETTLE);
    await expect(reopenedBlock.locator(`${slot("database-cell")}[data-column-id='${titleId}']`)).toHaveText(
      ["Third task", "Second task", "First task"],
      SETTLE
    );
    await expectStays(async () => {
      expect(await attrs(page, ids[1]!)).toEqual(secondBefore);
      expect(await listViews(page, tableId)).toEqual(before);
      expect(await page.evaluate(() => (window as unknown as { namedViewWrites: string[] }).namedViewWrites)).toEqual(
        []
      );
      for (const name of ["database-view-copy", "database-view-save", "database-view-dirty", "database-view-name"]) {
        await expect(first.locator(slot(name))).toHaveCount(0);
      }
    });
  } finally {
    await context.close();
  }
});
