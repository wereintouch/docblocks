import { type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, expectStays, openPane } from "./helpers";
import { lane } from "./helpers/database-board";
import { loadPlayground } from "./helpers/load-playground";

const slot = (name: string) => `[data-slot='docblocks/${name}']`;
test.setTimeout(90_000);

async function waitForDemo(page: Page) {
  await expect
    .poll(
      async () => {
        return page.evaluate(async () => {
          if (!window.__bridge) return false;
          try {
            const snapshot = await window.__bridge.snapshotTable("table-demo", {});
            return snapshot.columns.length === 20 && snapshot.page.rows.length === 300;
          } catch {
            return false;
          }
        });
      },
      { timeout: 60_000 }
    )
    .toBe(true);
  return page.evaluate(async () => {
    const snapshot = await window.__bridge!.snapshotTable("table-demo", {});
    const title = snapshot.columns.find((column) => column.name === "Title")!;
    const status = snapshot.columns.find((column) => column.name === "Status")!;
    return {
      titleId: title.id,
      titles: snapshot.page.rows.slice(0, 3).map((row) => row.cells[title.id]),
      lanes: Object.values(
        snapshot.page.rows.reduce<Record<string, number>>((counts, row) => {
          const value = String(row.cells[status.id]);
          counts[value] = (counts[value] ?? 0) + 1;
          return counts;
        }, {})
      ).sort(),
    };
  });
}

test("standalone formula preview shows ten samples and saves beyond the sample window", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    await loadPlayground(page, "/tables?views=1&large=1");
    await waitForDemo(page);
    await page.getByTestId("tables-item-name").getByText("Demo", { exact: true }).click();
    await page.locator(slot("database-add-column-trigger")).click();
    await page.getByRole("menuitem", { name: "Formula", exact: true }).click();
    const editor = page.locator(slot("database-formula-editor"));
    await editor.locator(slot("database-formula-name")).fill("Double");
    const expression = editor.locator(slot("database-formula-expression"));
    await expression.fill("mul(Count, 2)");
    await expect(editor.locator(slot("database-formula-preview-row"))).toHaveCount(10, SETTLE);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    const header = page.locator(slot("database-header-cell")).filter({ hasText: "Double" });
    await expect(header.locator(slot("database-formula-icon"))).toBeVisible(SETTLE);
    const grid = page.locator(slot("database-grid"));
    await grid.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(grid.locator(`${slot("database-cell")}[data-row='299'][data-computed='true']`)).toHaveText(
      "600",
      SETTLE
    );
    await header.locator(slot("database-column-menu")).click();
    await page.getByRole("menuitem", { name: "Formula", exact: true }).click();
    await expect(expression).toHaveValue("mul(`Count`, 2)");
  } finally {
    await context.close();
  }
});

for (const surface of ["tables", "document"] as const) {
  test(`large Demo grid on ${surface}`, async ({ browser }) => {
    const context = await editorContext(browser);
    const page = await context.newPage();
    try {
      if (surface === "tables") {
        await loadPlayground(page, "/tables?views=1&large=1");
      } else {
        const room = `large-grid-${crypto.randomUUID()}`;
        await openPane(page, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&views=1&large=1` });
      }
      const demo = await waitForDemo(page);
      expect(demo.titles).toEqual(["First task", "Second task", "Third task"]);
      expect(demo.lanes).toEqual([100, 100, 100]);
      if (surface === "document") {
        await page.evaluate(() => window.__paneDocs!.a!.insertBlock("database", { tableId: "table-demo" }));
      } else {
        await page
          .getByTestId("tables-item")
          .filter({ hasText: "Demo" })
          .first()
          .getByTestId("tables-item-name")
          .click();
      }
      const grid = page.locator(slot("database-grid"));
      const header = grid.locator(`${slot("database-header-cell")}[data-column-id='${demo.titleId}']`);
      await expect(header).toBeVisible(SETTLE);
      await expect(page.locator(slot("database-count"))).toHaveText("300 rows", { timeout: 60_000 });
      await expect.poll(() => grid.locator(slot("database-cell")).count(), SETTLE).toBeLessThan(1500);
      if (surface === "tables") {
        await grid.evaluate((el) =>
          el
            .closest<HTMLElement>('[data-slot="docblocks/editor"]')!
            .style.setProperty("--docblocks-database-row-height", "48px")
        );
        const title = grid.locator(`${slot("database-cell")}[data-column-id='${demo.titleId}']`);
        await title.first().click();
        for (let index = 0; index < 24; index++) await page.keyboard.press("ArrowDown");
        const selected = grid.locator(`${slot("database-cell")}[data-selected='true']`);
        await expect(selected).toHaveAttribute("data-row", "24");
        await expect(selected).toBeInViewport();
        await grid.evaluate((el) => {
          el.scrollTop = 7200;
        });
        await expect(title.first()).toHaveCSS("height", "48px");
        await expect(grid.locator(`${slot("database-cell")}[data-row='151']`).first()).toBeInViewport();
      }
      if (surface === "document") {
        await page.locator(slot("database-view-select")).click();
        await page.getByRole("option", { name: "Block view", exact: true }).click();
      }
      const before = (await header.boundingBox())!.y;
      await grid.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect.poll(() => grid.evaluate((element) => element.scrollTop), SETTLE).toBeGreaterThan(0);
      expect(Math.abs((await header.boundingBox())!.y - before)).toBeLessThan(3);
      const tail = grid.locator(`${slot("database-cell")}[data-column-id='${demo.titleId}'][data-row='299']`);
      await expect(tail).toHaveText("Task 300", SETTLE);
      await tail.dblclick();
      const input = page.locator(slot("database-cell-multiline"));
      await input.fill("Tail edited");
      await header.click();
      await expect(tail).toHaveText("Tail edited", SETTLE);
      await header.hover();
      const width = (await header.boundingBox())!.width;
      const seam = grid.locator(`${slot("database-col-resize")}[data-index='0']`);
      const box = (await seam.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 48, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => (await header.boundingBox())!.width, SETTLE).toBeGreaterThan(width + 35);
      if (surface === "tables") {
        const block = page.getByTestId("tables-grid");
        await block.locator(slot("board-kanban")).click();
        await block.locator(slot("board-group-option")).getByText("Status", { exact: true }).click();
        const first = lane(block, "todo");
        const scroll = first.locator(slot("board-scroll"));
        const cards = first.locator(slot("board-card"));
        await expect(cards).toHaveCount(10, SETTLE);
        await expect(scroll).toHaveCSS("scrollbar-width", "thin");
        const scrollbar = () => scroll.evaluate((el) => getComputedStyle(el).scrollbarColor);
        const color = await scrollbar();
        expect(color).not.toBe("auto");
        await scroll.hover();
        expect(await scrollbar()).toBe(color);
        await scroll.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await expect(cards).toHaveCount(20, SETTLE);
        await scroll.evaluate((el) => {
          el.scrollTop = 400;
        });
        await block.locator(slot("board-grid")).click();
        await expect(tail).toHaveText("Tail edited", SETTLE);
        await block.locator(slot("board-kanban")).click();
        await expectStays(async () => {
          await expect(cards).toHaveCount(20);
          expect(await scroll.evaluate((el) => el.scrollTop)).toBeCloseTo(400, 0);
        });
      }
    } finally {
      await context.close();
    }
  });
}
