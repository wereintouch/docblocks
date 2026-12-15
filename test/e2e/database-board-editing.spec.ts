import { expect, test } from "@playwright/test";

import { SETTLE, editorContext, expectStays } from "./helpers";
import { cards, lane, openBoard, slot } from "./helpers/database-board";

test("card fields, the focused create editor and a single dialog survive live updates", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, tableId, titleId } = await openBoard(page);
    await first.locator(slot("board-settings-trigger")).click();
    const settings = page.locator(slot("board-settings-popover"));
    await settings.locator(slot("board-fields")).getByRole("checkbox", { name: "Count" }).click();
    const details = settings.locator(slot("board-detail-fields"));
    await expect(details.getByRole("checkbox", { name: "Count" })).not.toBeChecked();
    await details.getByRole("checkbox", { name: "Done" }).click();
    await settings.getByRole("button", { name: "Apply" }).click();
    const card = cards(first, "todo").first();
    await expect(card).toContainText("Count: 1");
    await expect(card).not.toContainText("Done:");
    await card.click();
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
    await expect(dialog.getByText("Hidden fields")).toBeVisible();
    await expect(dialog.locator("details")).not.toHaveAttribute("open");
    await expect(dialog.getByRole("button", { name: "Done: No" })).toBeVisible();
    await expect(dialog.locator("details")).toContainText("Count");
    await dialog.getByText("Hidden fields").click();
    await dialog.getByRole("button", { name: "Count: 1" }).click();
    const count = dialog.getByLabel("Count", { exact: true });
    await count.fill("42");
    await expect(dialog.getByRole("button", { name: "Apply" })).toHaveCount(0);
    await count.press("Tab");
    await expect(card).toContainText("Count: 42", SETTLE);
    await dialog.getByRole("button", { name: "Title: First task" }).click();
    const title = dialog.getByLabel("Title", { exact: true });
    await title.fill("Local draft");
    await dialog.evaluate((el) => el.setAttribute("data-instance", "open"));
    await page.evaluate(
      async ({ tableId, titleId }) => {
        const bridge = window.__bridge!;
        const { page } = await bridge.snapshotTable(tableId, {});
        await bridge.batchRows(
          tableId,
          { ops: [{ op: "update", rowId: page.rows[1]!.id, cells: { [titleId]: "Peer edit" } }] },
          { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
        );
      },
      { tableId, titleId }
    );
    await expect(cards(first, "done")).toContainText("Peer edit", SETTLE);
    await expect(dialog).toHaveAttribute("data-instance", "open");
    await expect(title).toHaveValue("Local draft");
    await title.press("Enter");
    await expect(card).toContainText("Local draft", SETTLE);
    await page.mouse.click(2, 2);
    await expect(dialog).toBeHidden();
    await lane(first, "todo").locator(slot("board-add")).click();
    await expect(title).toBeFocused(SETTLE);
    await title.fill("Added from board");
    // Closing also flushes the active draft without a separate confirmation.
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(cards(first, "todo").last()).toContainText("Added from board", SETTLE);
    await lane(second, "todo").scrollIntoViewIfNeeded();
    await expect(cards(second, "todo")).toHaveText(["Local draft", "Added from board"], SETTLE);
  } finally {
    await context.close();
  }
});

test("block board restores card and dialog selections after switching views", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, statusId, titleId } = await openBoard(page);
    const id = (await first.getAttribute("data-block-id"))!;
    const secondId = (await second.getAttribute("data-block-id"))!;
    const readAttrs = (blockId: string) =>
      page.evaluate((key) => window.__paneDocs!.a!.toJSON().blocks[key]?.attrs, blockId);
    const secondBefore = await readAttrs(secondId);
    const select = first.locator(slot("database-view-select"));
    await first.locator(slot("board-settings-trigger")).click();
    await page.locator(slot("board-fields")).getByRole("checkbox", { name: "Count" }).click();
    await page.locator(slot("board-detail-fields")).getByRole("checkbox", { name: "Done" }).click();
    await page.locator(slot("board-settings-popover")).getByRole("button", { name: "Apply" }).click();
    await expect
      .poll(() => readAttrs(id), SETTLE)
      .toMatchObject({
        viewSource: "block",
        viewType: "kanban",
        boardGroupColumnId: statusId,
        boardTitleColumnId: titleId,
      });
    const saved = await readAttrs(id);
    expect(saved).toHaveProperty("boardFieldIds");
    expect(saved).toHaveProperty("boardDetailFieldIds");
    expect(await readAttrs(secondId)).toEqual(secondBefore);
    const card = cards(first, "todo").first();
    await select.click();
    await page.getByRole("option").filter({ hasNotText: "Block view" }).click();
    await expect(first.locator(slot("database-grid"))).toBeVisible(SETTLE);
    await select.click();
    await page.getByRole("option", { name: "Block view", exact: true }).click();
    await expect(card).toContainText("Count: 1", SETTLE);
    await expect(card).not.toContainText("Done:");
    expect(await readAttrs(id)).toMatchObject(saved!);
    await card.click();
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await expect(dialog.getByRole("button", { name: "Done: No" })).toBeVisible();
    await expect(dialog.locator("details")).toContainText("Count");
  } finally {
    await context.close();
  }
});

test("the move menu remains available without hover on touchscreens", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  try {
    const page = await context.newPage();
    const { first } = await openBoard(page);
    const trigger = lane(first, "todo").locator(slot("board-move"));
    await page.mouse.move(1, 1);
    await expect(trigger).toHaveCSS("opacity", "1");
    await trigger.tap();
    await expect(page.getByRole("button", { name: "doing", exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("view and published documents retain board content without data or layout actions", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first } = await openBoard(page);
    await page.getByTestId("publish-a").click();
    for (const mode of ["View mode", "Published"]) {
      await page.locator(slot("doc-header-mode")).getByRole("button", { name: mode, exact: true }).click();
      await expect(cards(first, "todo").first()).toHaveText("First task", SETTLE);
      const controls = [
        "board-settings",
        "database-view-bar",
        "database-filter",
        "database-sort",
        "board-add",
        "board-move",
        "database-formula",
      ]
        .map(slot)
        .join(",");
      await expectStays(async () => expect(first.locator(controls)).toHaveCount(0));
    }
  } finally {
    await context.close();
  }
});
