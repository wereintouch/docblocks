import { expect, test } from "@playwright/test";

import { SETTLE, editorContext } from "./helpers";
import { openBoardDemo, slot } from "./helpers/database-board";

test("row details keep focus, calendars, time segments and searchable choices inside the modal", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { tableId, statusId, doing } = await openBoardDemo(page);
    const { id, day, at } = await page.evaluate(async (id) => {
      const bridge = window.__bridge!;
      const ctx = () => ({ issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() });
      const { columns, page } = await bridge.snapshotTable(id, {});
      const day = (
        await bridge.createColumn(
          id,
          { column: { name: "Day", type: "date", position: columns.length, nullable: true } },
          ctx()
        )
      ).result.id;
      const at = (
        await bridge.createColumn(
          id,
          { column: { name: "At", type: "timestamptz", position: columns.length + 1, nullable: true } },
          ctx()
        )
      ).result.id;
      await bridge.batchRows(
        id,
        { ops: [{ op: "update", rowId: page.rows[0]!.id, cells: { [day]: "2026-03-10", [at]: "2026-03-11T12:15" } }] },
        ctx()
      );
      return { id: window.__paneDocs!.a!.insertBlock("database", { tableId: id }), day, at };
    }, tableId);
    const block = page.locator(`${slot("block")}[data-block-id='${id}']`);
    const cell = (column: string) => block.locator(`${slot("database-cell")}[data-column-id='${column}']`).first();
    const read = () =>
      page.evaluate(async (id) => (await window.__bridge!.snapshotTable(id, {})).page.rows[0]!.cells, tableId);
    await cell(statusId).hover();
    await block.locator(slot("database-row-expand")).first().click();
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await expect(dialog.getByRole("heading")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(dialog.getByRole("button", { name: /^Day:/ })).toContainText((await cell(day).innerText()).trim());
    await dialog.getByRole("button", { name: /^Day:/ }).click();
    await dialog.getByRole("button", { name: /March 15/ }).click();
    await expect.poll(read, SETTLE).toMatchObject({ [day]: "2026-03-15" });
    await expect(dialog.getByRole("button", { name: /^Day:/ })).toBeFocused();
    await dialog.getByRole("button", { name: /^At:/ }).click();
    await dialog.getByRole("button", { name: /March 16/ }).click();
    const minutes = dialog.locator('[data-slot="time-segments"] [data-segment="m"]');
    await minutes.fill("35");
    await minutes.press("Enter");
    const expected = await page.evaluate(() => new Date(2026, 2, 16, 12, 35).toISOString().replace(".000Z", "Z"));
    await expect.poll(read, SETTLE).toMatchObject({ [at]: expected });
    const status = dialog.getByRole("button", { name: "Status: todo" });
    const chip = slot("database-ref-chip");
    await expect(status.locator(chip)).toHaveCSS(
      "background-color",
      await cell(statusId)
        .locator(chip)
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    );
    await status.click();
    await dialog.getByRole("searchbox").fill("doing");
    await dialog.getByRole("button", { name: "doing" }).press("Enter");
    await expect.poll(read, SETTLE).toMatchObject({ [statusId]: doing });
    await expect(dialog.getByRole("button", { name: "Status: doing" })).toBeFocused();
    await dialog.getByRole("button", { name: "Done: No" }).click();
    await expect(dialog.getByRole("checkbox", { name: "Done" })).toBeChecked();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(block.locator(slot("database-cell-checkbox")).first()).toBeChecked(SETTLE);
  } finally {
    await context.close();
  }
});
