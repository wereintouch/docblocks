// The filter's pickers' stand: the condition's field, operator, and value
// pick through the package's popovers (no native select), the enum's option
// keeps its row id on the wire, and the boolean stands exactly two options
// (no empty's entry — a boolean cell is never null).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/**
 * The pane's default-bridge demo table (the playground seeds it per page at
 * module load — id `table-demo` (derived from the name), name "Demo",
 * 3 rows). Polls until the async seed settles and returns the first
 * table's ref.
 */
async function bridgeDemoTable(page: Page): Promise<{ id: string; name: string }> {
  let result: { id: string; name: string } | null = null;
  await expect
    .poll(async () => {
      result = await page.evaluate(async () => {
        if (window.__bridge === undefined) return null;
        const tables = await window.__bridge.listTables();
        return tables.find((table) => table.name === "Demo") ?? null;
      });
      return result;
    }, SETTLE)
    .not.toBeNull();
  return result!;
}

test("the filter's field, operator, and value pick through the package's popovers (the enum's id and the boolean's two-option stand)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `db-filter-pickers-${Math.random().toString(36).slice(2, 8)}`, { light: true });
    const demo = await bridgeDemoTable(a);
    const blockId = (await a.evaluate(
      (tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }),
      demo.id
    ))!;
    const columnIds = await a.evaluate(async (tableId) => {
      const schema = await window.__bridge!.describeTable(tableId);
      const idOf = (name: string) => schema.columns.find((column) => column.name === name)?.id ?? "";
      return { title: idOf("Title"), done: idOf("Done"), status: idOf("Status") };
    }, demo.id);
    const grid = a.locator(`[data-block-id='${blockId}']`);
    await expect(grid.locator("[data-slot='docblocks/database-cell']")).toHaveCount(12, SETTLE);

    const filterControl = grid.locator("[data-slot='docblocks/database-filter']");
    await filterControl.click();
    const popover = a.locator("[data-slot='popover-content']", {
      has: a.locator("[data-slot='docblocks/filter-builder']"),
    });
    await expect(popover).toBeVisible(SETTLE);
    // The audit: no native select in the filter (the field / the operator /
    // the value stand the package's popovers).
    await expect(popover.locator("select")).toHaveCount(0);

    const condition = () => popover.locator("[data-slot='docblocks/filter-condition']").first();
    // The controller's row: the field's press + the option's pick.
    const pickColumn = async (columnId: string) => {
      await condition().locator("[data-slot='docblocks/filter-column']").click();
      await a.locator(`[data-slot='docblocks/filter-column-option'][data-column-id='${columnId}']`).click();
      await expect(condition()).toHaveAttribute("data-column-id", columnId, SETTLE);
    };
    const blockFilter = () =>
      a.evaluate((id) => {
        const block = window.__paneDocs!.a!.toJSON().blocks[id];
        return block?.type === "database" ? block.attrs?.filter : null;
      }, blockId);

    // --- The enum's condition: the field's popover, the operator's popover,
    //     the option's pick (the wire keeps the option's row id).
    await popover.locator("[data-slot='docblocks/filter-add-condition']").first().click();
    await expect(condition()).toHaveCount(1, SETTLE);
    await pickColumn(columnIds.status);
    await condition().locator("[data-slot='docblocks/filter-operator']").click();
    await a.locator("[data-slot='docblocks/filter-operator-option'][data-operator='is']").click();
    await condition().locator("[data-slot='docblocks/filter-value']").click();
    const doneOption = a.locator("[data-slot='docblocks/database-enum-picker-row']", { hasText: "done" }).first();
    await expect(doneOption).toBeVisible(SETTLE);
    const doneId = await doneOption.getAttribute("data-option-value");
    await doneOption.click();
    await expect(condition().locator("[data-slot='docblocks/filter-value']")).toHaveText("done", SETTLE);
    await popover.locator("[data-slot='docblocks/filter-apply']").click();
    await expect(grid.locator("[data-slot='docblocks/database-cell']")).toHaveCount(4, SETTLE);
    await expect(grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnIds.title}']`)).toHaveText(
      "Second task",
      SETTLE
    );
    expect(await blockFilter()).toMatchObject({
      logic: "and",
      conditions: [{ columnId: columnIds.status, op: "is", value: doneId }],
    });

    // --- The boolean's condition: exactly two options, no empty's entry;
    //     the wire keeps the boolean itself (the bridge's strict compare).
    await filterControl.click();
    await popover.locator("[data-slot='docblocks/filter-clear']").click();
    await expect(popover.locator("[data-slot='docblocks/filter-condition']")).toHaveCount(0, SETTLE);
    await popover.locator("[data-slot='docblocks/filter-add-condition']").first().click();
    await pickColumn(columnIds.done);
    await condition().locator("[data-slot='docblocks/filter-value']").click();
    const booleanOptions = a.locator("[data-slot='docblocks/filter-value-option']");
    await expect(booleanOptions).toHaveCount(2, SETTLE);
    await expect(booleanOptions.nth(0)).toHaveAttribute("data-value", "true");
    await expect(booleanOptions.nth(1)).toHaveAttribute("data-value", "false");
    await expect(
      a.locator("[data-slot='docblocks/database-enum-picker-clear'], [data-slot='docblocks/database-row-picker-clear']")
    ).toHaveCount(0);
    await booleanOptions.nth(0).click();
    await expect(condition().locator("[data-slot='docblocks/filter-value']")).toHaveText("true", SETTLE);
    await popover.locator("[data-slot='docblocks/filter-apply']").click();
    await expect(grid.locator("[data-slot='docblocks/database-cell']")).toHaveCount(4, SETTLE);
    await expect(grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnIds.title}']`)).toHaveText(
      "Second task",
      SETTLE
    );
    const booleanFilter = (await blockFilter()) as { conditions: Array<{ columnId: string; value: unknown }> } | null;
    expect(booleanFilter?.conditions[0]?.columnId).toBe(columnIds.done);
    expect(booleanFilter?.conditions[0]?.value).toBe(true);
  } finally {
    await context.close();
  }
});
