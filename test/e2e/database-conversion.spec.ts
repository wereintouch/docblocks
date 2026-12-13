import { type Locator, type Page, expect, test } from "@playwright/test";

import { RELAY, SETTLE, editorContext, expectStays, openPane } from "./helpers";

const DEMO_COUNTS = ["1", "2", "3"];
const DEMO_TITLES = ["First task", "Second task", "Third task"];

async function openProjectedDemo(page: Page, filterTitle?: string) {
  const room = `db-conversion-${crypto.randomUUID()}`;
  await openPane(page, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&formulas=1` });

  let seed: { tableId: string; countId: string; titleId: string } | null = null;
  await expect
    .poll(async () => {
      seed = await page.evaluate(async (rowCount) => {
        const bridge = window.__bridge;
        if (!bridge) return null;
        const demo = (await bridge.listTables()).find(({ name }) => name === "Demo");
        if (!demo) return null;
        const snapshot = await bridge.snapshotTable(demo.id, {});
        const count = snapshot.columns.find(({ name }) => name === "Count");
        const title = snapshot.columns.find(({ name }) => name === "Title");
        if (!count || !title || snapshot.page.rows.length !== rowCount) return null;
        return { tableId: demo.id, countId: count.id, titleId: title.id };
      }, DEMO_COUNTS.length);
      return seed;
    }, SETTLE)
    .not.toBeNull();

  const { tableId, countId, titleId } = seed!;
  const blockId = await page.evaluate(
    ({ tableId, titleId, filterTitle }) =>
      window.__paneDocs!.a!.insertBlock("database", {
        tableId,
        ...(filterTitle === undefined
          ? {}
          : { filter: { logic: "and", conditions: [{ columnId: titleId, op: "is", value: filterTitle }] } }),
      }),
    { tableId, titleId, filterTitle }
  );
  const block = page.locator(`[data-block-id='${blockId}']`);
  const grid = block.locator("[data-slot='docblocks/database-grid']");
  await expect(grid).toBeVisible(SETTLE);
  return { block, grid, tableId, countId, titleId };
}

function conversionCells(grid: Locator, columnId: string) {
  return grid.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`);
}

async function readConversionColumn(page: Page, tableId: string, columnId: string) {
  return page.evaluate(
    async ({ tableId, columnId }) => {
      const handle = await window.__bridge!.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
      const snapshot = await handle.snapshotTable(tableId, {});
      const column = snapshot.columns.find(({ id }) => id === columnId);
      return {
        type: column?.type,
        revision: column?.revision,
        cells: snapshot.page.rows.map((row) => row.cells[columnId]),
      };
    },
    { tableId, columnId }
  );
}

async function openConversionPreview(page: Page, grid: Locator, columnId: string, target: "text" | "integer") {
  const header = grid.locator(`[data-slot='docblocks/database-header-cell'][data-column-id='${columnId}']`);
  await header.locator("[data-slot='docblocks/database-column-menu']").click(SETTLE);
  const convert = page.locator("[data-slot='docblocks/database-column-convert']");
  await expect(convert).toBeVisible(SETTLE);
  await convert.click();

  const dialog = page.locator("[data-slot='docblocks/database-conversion-dialog']");
  await expect(dialog).toBeVisible(SETTLE);
  const apply = dialog.getByRole("button", { name: "Apply conversion", exact: true });
  await dialog.getByRole("combobox", { name: "Target type" }).selectOption(target, SETTLE);
  await expect(apply).toBeDisabled();
  await dialog.getByRole("button", { name: "Preview conversion", exact: true }).click();
  const preview = dialog.locator("[data-slot='docblocks/database-conversion-preview']");
  await expect(preview).toBeVisible(SETTLE);
  return { dialog, apply, preview };
}

test("previews and converts Count to text, then undoes and redoes the conversion", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { block, grid, tableId, countId } = await openProjectedDemo(page);
    const cells = conversionCells(grid, countId);
    const undo = block.locator("[data-slot='docblocks/database-undo']");
    const redo = block.locator("[data-slot='docblocks/database-redo']");
    const readCount = () => readConversionColumn(page, tableId, countId);
    const before = await readCount();
    expect(before).toMatchObject({ type: "integer", cells: DEMO_COUNTS });
    await expect(cells.and(grid.locator("[data-kind='number']"))).toHaveText(DEMO_COUNTS, SETTLE);
    await expect(undo).toBeDisabled();

    const { dialog, apply, preview } = await openConversionPreview(page, grid, countId, "text");
    await expect(preview.getByRole("status")).toHaveText("Invalid rows: 0");
    for (const value of DEMO_COUNTS) {
      await expect(preview.getByRole("button", { name: new RegExp(`: ${value} → ${value}$`) })).toBeVisible();
    }
    await expectStays(async () => {
      expect(await readCount()).toEqual(before);
      await expect(undo).toBeDisabled();
    });

    const expectCount = async (type: "integer" | "text", kind: "number" | "text") => {
      await expect.poll(readCount, SETTLE).toMatchObject({ type, cells: DEMO_COUNTS });
      await expect(cells.and(grid.locator(`[data-kind='${kind}']`))).toHaveText(DEMO_COUNTS, SETTLE);
    };
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(dialog).toBeHidden(SETTLE);
    await expectCount("text", "text");

    await undo.click(SETTLE);
    await expectCount("integer", "number");
    await expect(undo).toBeDisabled(SETTLE);
    await redo.click(SETTLE);
    await expectCount("text", "text");
    await expect(redo).toBeDisabled(SETTLE);
  } finally {
    await context.close();
  }
});

test("blocks text-to-integer conversion when filtered-out rows also contain invalid values", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const visibleTitles = DEMO_TITLES.slice(0, 1);
    const { block, grid, tableId, titleId } = await openProjectedDemo(page, visibleTitles[0]);
    const cells = conversionCells(grid, titleId);
    await expect(cells).toHaveText(visibleTitles, SETTLE);
    const readTitle = () => readConversionColumn(page, tableId, titleId);
    const before = await readTitle();
    expect(before).toMatchObject({ type: "text", cells: DEMO_TITLES });

    const { dialog, apply, preview } = await openConversionPreview(page, grid, titleId, "integer");
    await expect(preview.getByRole("status")).toHaveText(`Invalid rows: ${DEMO_TITLES.length}`);
    await expect(
      preview.getByRole("list", { name: "Problem rows" }).getByRole("button", { name: /Invalid integer$/ })
    ).toHaveCount(DEMO_TITLES.length);
    await expectStays(async () => {
      await expect(apply).toBeDisabled();
      expect(await readTitle()).toEqual(before);
    });
    await preview.getByRole("list", { name: "Problem rows" }).getByRole("button").first().click();
    await expect(dialog).toBeHidden(SETTLE);
    await expect(cells).toHaveAttribute("data-selected", "true");
    await expect(cells).toHaveText(visibleTitles, SETTLE);
    await expect(block.locator("[data-slot='docblocks/database-undo']")).toBeDisabled();
  } finally {
    await context.close();
  }
});
