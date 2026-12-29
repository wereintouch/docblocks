import { expect, test } from "@playwright/test";

import { SETTLE, editorContext } from "./helpers";
import { lane, openBoard, openBoardDemo, slot } from "./helpers/database-board";

test("hover opens the grid row dialog; idle, blur and close each commit the active field", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { tableId, titleId } = await openBoardDemo(page);
    const blockId = await page.evaluate(
      (id) => window.__paneDocs!.a!.insertBlock("database", { tableId: id }),
      tableId
    );
    const grid = page.locator(`[data-block-id='${blockId}']`);
    const title = grid.locator(`${slot("database-cell")}[data-column-id='${titleId}']`).first();
    const expand = grid.locator(slot("database-row-expand"));
    const menu = grid.locator(slot("database-row-menu-trigger"));
    const rail = grid.locator(slot("database-row-menu")).first();
    await expect(title).toHaveText("First task", SETTLE);
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.documentElement.classList.toggle("dark", enabled), dark);
      await grid.locator(slot("database-header-cell")).first().hover();
      await expect(menu.first()).toHaveCSS("opacity", "0");
      const idle = await title.evaluate((cell) => getComputedStyle(cell).backgroundColor);
      await title.hover();
      await expect(title).not.toHaveCSS("background-color", idle);
      await expect(expand.first()).toHaveCSS("opacity", "1");
      await expect(menu.first()).toHaveCSS("opacity", "1");
      await expect(menu.nth(1)).toHaveCSS("opacity", "0");
      const left = (await expand.first().boundingBox())!;
      const right = (await menu.first().boundingBox())!;
      const bounds = (await rail.boundingBox())!;
      expect(left.x).toBeGreaterThanOrEqual(bounds.x);
      expect(left.x + left.width).toBeLessThanOrEqual(right.x);
      expect(right.x + right.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      const opaque = async () => {
        const color = await expand.first().evaluate((button) => getComputedStyle(button).backgroundColor);
        expect(color).not.toMatch(/rgba\(|\/|transparent/);
      };
      await opaque();
      await expand.first().hover();
      await opaque();
    }
    await expect(expand.nth(1)).toHaveCSS("opacity", "0");
    await expand.first().click();
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await dialog.getByRole("button", { name: "Title: First task" }).click();
    const input = dialog.getByLabel("Title", { exact: true });
    await input.fill("Idle edit");
    await expect(title).toHaveText("Idle edit", SETTLE);
    await expect(input).toBeFocused();
    await input.fill("Blur edit");
    await dialog.getByRole("button", { name: "Count: 1" }).click();
    await expect(title).toHaveText("Blur edit", SETTLE);
    await dialog.getByLabel("Count", { exact: true }).fill("52");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const count = grid.locator(`${slot("database-cell")}[data-row='0'][data-col='1']`);
    await expect(count).toHaveText("52", SETTLE);
    await grid.locator(slot("database-undo")).click();
    await expect(count).toHaveText("1", SETTLE);
    await expect(title).toHaveText("Blur edit");
  } finally {
    await context.close();
  }
});

test("lane drag edits only the settings draft until Apply", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, todo: todoKey, doing: doingKey } = await openBoard(page);
    const blockId = (await first.getAttribute("data-block-id"))!;
    const attrs = () => page.evaluate((id) => window.__paneDocs!.a!.toJSON().blocks[id]?.attrs, blockId);
    await first.locator(slot("board-settings-trigger")).click();
    const settings = page.locator(slot("board-settings-popover"));
    const items = settings.locator(slot("board-settings-lane"));
    const todo = items.filter({ hasText: "todo" }).locator(slot("board-lane-move"));
    const doing = items.filter({ hasText: "doing" }).locator(slot("board-lane-move"));
    await todo.scrollIntoViewIfNeeded();
    await doing.scrollIntoViewIfNeeded();
    const box = (await doing.boundingBox())!;
    await todo.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85, { steps: 20 });
    await page.mouse.up();
    const order = async () => (await items.allTextContents()).filter((name) => ["doing", "todo"].includes(name));
    await expect.poll(order).toEqual(["doing", "todo"]);
    const left = async (name: string) => (await lane(first, name).boundingBox())!.x;
    expect(await left("todo")).toBeLessThan(await left("doing"));
    await items.filter({ hasText: "todo" }).getByRole("checkbox", { name: "todo" }).uncheck();
    await settings.getByRole("button", { name: "Apply" }).click();
    await expect(lane(first, "todo")).toHaveCount(0, SETTLE);
    await expect.poll(attrs, SETTLE).toMatchObject({ boardHiddenLanes: [todoKey] });
    const saved = await attrs();
    const orderSaved = saved?.boardLaneOrder;
    expect(Array.isArray(orderSaved)).toBe(true);
    if (!Array.isArray(orderSaved)) throw new Error("Missing board lane order");
    expect(orderSaved).toContain(doingKey);
    expect(orderSaved).toContain(todoKey);
    expect(orderSaved.indexOf(doingKey)).toBeLessThan(orderSaved.indexOf(todoKey));
  } finally {
    await context.close();
  }
});
