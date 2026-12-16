import { type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, expectStays, openPane } from "./helpers";

const IMPORT_SAMPLE = "Inspect the sample";
const IMPORT_FILE = { name: "tasks.csv", mimeType: "text/csv", contents: `Task\n${IMPORT_SAMPLE}\n` };

const IMPORTED_TABLE_NAME = "Imported tasks";

async function linkedTables(page: Page): Promise<unknown[]> {
  return page.evaluate(() =>
    Object.values(window.__paneDocs!.a!.toJSON().blocks)
      .filter((block) => block.type === "database")
      .map((block) => block.attrs?.tableId)
  );
}

test("the Database slash import creates a table and links it only when explicitly selected", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Chromium import wizard coverage");
  const room = `database-import-${crypto.randomUUID()}`;
  await openPane(page, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&imports=1` });

  const editor = page.getByTestId("doc-a");
  await editor.locator('[data-slot="docblocks/block-content"]').first().click();
  await page.keyboard.type("/database");
  await page.getByRole("menuitem", { name: "Database", exact: true }).click();

  const picker = page.locator('[data-slot="docblocks/slash-database-picker"]');
  await picker.getByRole("button", { name: "Import table", exact: true }).click();
  const create = picker.getByRole("button", { name: "Create table", exact: true });
  await expect(create).toBeDisabled();

  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    picker.getByRole("button", { name: "Choose file", exact: true }).click(),
  ]);
  await chooser.setFiles({
    name: IMPORT_FILE.name,
    mimeType: IMPORT_FILE.mimeType,
    buffer: Buffer.from(IMPORT_FILE.contents),
  });
  await expect(picker.getByText(IMPORT_FILE.name, { exact: true })).toBeVisible();
  await expect(picker.getByText(`${Buffer.byteLength(IMPORT_FILE.contents)} bytes`)).toBeVisible();
  await expect(picker.getByRole("button", { name: "Replace file" })).toBeVisible();
  await expect(
    picker.getByRole("table", { name: "Sample rows" }).getByRole("cell", { name: IMPORT_SAMPLE })
  ).toBeVisible(SETTLE);
  expect(await linkedTables(page)).toEqual([]);

  await picker.getByRole("textbox", { name: "Table name", exact: true }).fill(IMPORTED_TABLE_NAME);
  await create.click();
  const report = picker.getByRole("region", { name: "Import report" });
  await expect(report.getByRole("status")).toContainText("Import complete", SETTLE);
  await expect(report.getByRole("status")).toContainText("1 of 1 rows processed");
  const importedTable = await page.evaluate(async (name) => {
    const tables = await window.__bridge!.listTables();
    return tables.find((table) => table.name === name);
  }, IMPORTED_TABLE_NAME);
  expect(importedTable).toBeDefined();

  const select = report.getByRole("button", { name: "Select table", exact: true });
  await expect(select).toBeEnabled();
  await expectStays(async () => expect(await linkedTables(page)).toEqual([]));
  await select.click();

  await expect(picker).toBeHidden();
  const block = editor.locator('[data-block-type="database"]:not([data-slot="docblocks/row"])');
  await expect(block).toHaveCount(1, SETTLE);
  await expect(block.locator('[data-slot="docblocks/database-name"]')).toHaveText(IMPORTED_TABLE_NAME, SETTLE);
  await expect(block.getByText(IMPORT_SAMPLE, { exact: true })).toBeVisible(SETTLE);
  expect(await linkedTables(page)).toEqual([importedTable!.id]);
});
