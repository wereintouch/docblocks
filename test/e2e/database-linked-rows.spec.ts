import { expect, test } from "@playwright/test";

import { SETTLE, editorContext } from "./helpers";
import { openBoardDemo, slot } from "./helpers/database-board";

test("row links keep their IDs when the display changes and open above the current grid or board card", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { tableId, titleId, statusId } = await openBoardDemo(page);
    const { blockId, personId, codeId } = await page.evaluate(async (id) => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const { result: people } = await bridge.createTable({ name: "Contacts" }, ctx());
      const add = async (name: string, position: number) =>
        (await bridge.createColumn(people.id, { column: { name, position, type: "text", nullable: true } }, ctx()))
          .result.id;
      const nameId = await add("Full name", 0);
      const codeId = await add("Alias", 1);
      const { result } = await bridge.batchRows(
        people.id,
        { ops: [{ op: "create", row: { [nameId]: "Ada Lovelace", [codeId]: "AL" }, beforeRowId: null }] },
        ctx()
      );
      const blockId = window.__paneDocs!.a!.insertBlock("database", { tableId: id, viewSource: "block" });
      return { blockId, personId: result.rows[0]!.id, codeId };
    }, tableId);
    const block = page.locator(`[data-block-id='${blockId}']`);
    const form = page.locator(slot("database-add-column-form"));
    const display = form.locator(slot("database-ref-display-column"));
    const save = form.locator(slot("database-add-column-create"));
    await block.locator(slot("database-add-column-trigger")).click();
    await page.locator('[data-column-entry="row-links"]').click();
    await form.locator(slot("database-add-column-name")).fill("Contacts");
    await form.locator(slot("database-add-column-ref")).click();
    await page.getByRole("option", { name: "Contacts", exact: true }).click();
    await display.click();
    await page.getByRole("option", { name: "Alias", exact: true }).click();
    await save.click();
    await expect(form).toBeHidden(SETTLE);
    const link = await page.evaluate(
      async ({ tableId, personId }) => {
        const bridge = window.__bridge!;
        const { columns, page } = await bridge.snapshotTable(tableId, {});
        const column = columns.find((c) => c.name === "Contacts")!;
        await bridge.batchRows(
          tableId,
          { ops: [{ op: "update", rowId: page.rows[0]!.id, cells: { [column.id]: [personId] } }] },
          { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() }
        );
        return column;
      },
      { tableId, personId }
    );
    expect(link.reference?.displayColumnId).toBe(codeId);
    const chip = block.locator(`button${slot("database-ref-chip")}[data-option-value='${personId}']`);
    await expect(chip).toHaveText("AL", SETTLE);
    await chip.click();
    const dialogs = block.locator("dialog[open]");
    await expect(dialogs).toContainText("Ada Lovelace");
    await page.keyboard.press("Escape");
    await expect(dialogs).toHaveCount(0);
    await block
      .locator(`${slot("database-header-cell")}[data-column-id='${link.id}']`)
      .locator(slot("database-column-menu"))
      .click();
    await page.locator(slot("database-column-edit-options")).click();
    await expect(display).toHaveText("Alias");
    await display.click();
    await page.getByRole("option", { name: "Default", exact: true }).click();
    await save.click();
    await expect(chip).toHaveText("Ada Lovelace", SETTLE);
    await page.evaluate(
      ({ blockId, titleId, statusId, linkId }) =>
        window.__paneDocs!.a!.updateBlock(blockId, {
          viewType: "kanban",
          boardGroupColumnId: statusId,
          boardTitleColumnId: titleId,
          boardFieldIds: [linkId],
        }),
      { blockId, titleId, statusId, linkId: link.id }
    );
    const card = block.locator(slot("board-card-container")).filter({ hasText: "First task" });
    await card.getByRole("button", { name: "Ada Lovelace", exact: true }).click();
    await expect(dialogs).toHaveCount(1);
    await expect(dialogs).toContainText("AL");
    await page.keyboard.press("Escape");
    await card.locator(slot("board-card")).click({ position: { x: 10, y: 10 } });
    await dialogs.getByRole("button", { name: "Ada Lovelace", exact: true }).click();
    await expect(dialogs).toHaveCount(2);
    await expect(dialogs.last()).toContainText("AL");
    await page.keyboard.press("Escape");
    await expect(dialogs).toHaveCount(1);
    await expect(dialogs).toContainText("First task");
    await dialogs.getByRole("button", { name: "Contacts: Ada Lovelace" }).click();
    const choice = dialogs.getByRole("checkbox", { name: "Ada Lovelace" });
    await expect(choice).toBeChecked();
    await choice.press("Space");
    await expect(choice).not.toBeChecked();
    await choice.press("Space");
    await expect(choice).toBeChecked();
  } finally {
    await context.close();
  }
});
