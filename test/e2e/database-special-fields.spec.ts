import { type Locator, type Page, expect, test } from "@playwright/test";

import { SETTLE, expectStays, openPane } from "./helpers";

const COLUMN_WIDTH = 240;
const SCROLL_DISTANCE = 120;
const ALIGNMENT_TOLERANCE = 1;

interface RatingFormValues {
  style: string;
  color: string;
  max: string;
}

function slot(root: Page | Locator, name: string) {
  return root.locator(`[data-slot='docblocks/${name}']`);
}

async function openDemoGrid(page: Page, columnWidths?: number[]) {
  await openPane(page, "a", `db-special-fields-${crypto.randomUUID()}`);
  const demoTableId = () =>
    page.evaluate(async () => (await window.__bridge?.listTables())?.find((table) => table.name === "Demo")?.id);
  await expect.poll(demoTableId, SETTLE).toBeDefined();
  const tableId = (await demoTableId())!;
  const blockId = await page.evaluate(
    ({ tableId, columnWidths }) =>
      window.__paneDocs!.a!.insertBlock(
        "database",
        columnWidths === undefined ? { tableId } : { tableId, columnWidths }
      ),
    { tableId, columnWidths }
  );
  const block = page.locator(`[data-slot='docblocks/block'][data-block-id='${blockId}']`);
  const grid = slot(block, "database-grid");
  await expect(grid).toBeVisible(SETTLE);
  return { block, grid, tableId };
}

function headerNamed(grid: Locator, name: string) {
  return slot(grid, "database-header-cell").filter({ has: grid.page().getByText(name, { exact: true }) });
}

async function columnIdOf(header: Locator) {
  await expect(header).toHaveAttribute("data-column-id", /.+/, SETTLE);
  return (await header.getAttribute("data-column-id"))!;
}

function cellsOf(grid: Locator, columnId: string) {
  return slot(grid, "database-cell").and(grid.locator(`[data-column-id='${columnId}']`));
}

function summaryOf(grid: Locator, columnId: string) {
  return slot(grid, "database-summary").and(grid.locator(`[data-column-id='${columnId}']`));
}

async function openColumnForm(grid: Locator, entry: "user" | "rating", name: string) {
  const page = grid.page();
  const menu = page.locator("[data-slot='dropdown-menu-content']");
  await slot(grid, "database-add-column-trigger").click();
  await expect(menu).toBeVisible(SETTLE);
  await menu.locator(`[data-column-entry='${entry}']`).click();
  await expect(menu).toBeHidden(SETTLE);
  const form = slot(page, "database-add-column-form");
  await slot(form, "database-add-column-name").fill(name);
  return form;
}

async function saveColumnForm(form: Locator) {
  await slot(form, "database-add-column-create").click();
  await expect(form).toBeHidden(SETTLE);
}

async function editRatingForm(header: Locator) {
  const page = header.page();
  await slot(header, "database-column-menu").click();
  await slot(page, "database-column-edit-options").click();
  const form = slot(page, "database-add-column-form");
  await expect(form).toBeVisible(SETTLE);
  return form;
}

async function setRating(form: Locator, { style, color, max }: RatingFormValues) {
  await form.getByRole("button", { name: style, exact: true }).click();
  await slot(form, "database-rating-color").fill(color);
  await slot(form, "database-rating-max").fill(max);
}

async function expectRatingSettings(form: Locator, { style, color, max }: RatingFormValues) {
  await expect(form.getByRole("button", { name: style, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(slot(form, "database-rating-color")).toHaveValue(color);
  await expect(slot(form, "database-rating-max")).toHaveValue(max);
}

async function chooseSummary(summary: Locator, op: "sum" | "none") {
  await summary.getByRole("button").click();
  const menu = summary.page().locator("[data-slot='dropdown-menu-content']");
  await menu.locator(`[data-summary-op='${op}']`).click();
  await expect(menu).toBeHidden(SETTLE);
}

test("a user column stores the catalog selection and displays its @label", async ({ page }) => {
  const { grid, tableId } = await openDemoGrid(page);
  const form = await openColumnForm(grid, "user", "Reviewer");
  await saveColumnForm(form);
  const columnId = await columnIdOf(headerNamed(grid, "Reviewer"));
  const cell = cellsOf(grid, columnId).first();
  await cell.click();
  const picker = slot(page, "database-user-picker");
  await expect(cell).toHaveAttribute("data-selected", "true");
  await expectStays(async () => expect(await picker.count()).toBe(0));
  await cell.click();
  await expect(picker.getByRole("option", { name: "@Grace Hopper" })).toBeVisible(SETTLE);
  await picker.getByRole("combobox").fill("NoSuchUser");
  await expect(picker.getByRole("status")).toHaveText("No users found", SETTLE);
  await picker.getByRole("combobox").fill("Hopper");
  await expect(picker.getByRole("option")).toHaveText(["@Grace Hopper"], SETTLE);
  await picker.getByRole("option", { name: "@Grace Hopper", exact: true }).click();
  await expect(picker).toBeHidden(SETTLE);
  await expect(slot(cell, "database-cell-display")).toHaveText("@Grace Hopper", SETTLE);

  const rowId = await cell.getAttribute("data-row-id");
  await expect
    .poll(
      () =>
        page.evaluate(
          async ({ tableId, rowId, columnId }) => {
            const { page } = await window.__bridge!.snapshotTable(tableId, {});
            return page.rows.find((row) => row.id === rowId)?.cells[columnId];
          },
          { tableId, rowId, columnId }
        ),
      SETTLE
    )
    .toBe("u2");
});

test("a rating uses the chosen style, color and maximum and keeps its score after configuration changes", async ({
  page,
}) => {
  const { grid } = await openDemoGrid(page);
  const initial = { style: "Heart", color: "#d946ef", max: "4" };
  const updated = { style: "Flag", color: "#2563eb", max: "5" };
  const form = await openColumnForm(grid, "rating", "Impact");
  await setRating(form, initial);
  await saveColumnForm(form);

  const header = headerNamed(grid, "Impact");
  const cell = cellsOf(grid, await columnIdOf(header)).first();
  await cell.click();
  await page.keyboard.press("F2");
  const options = slot(page, "database-rating-options");
  await expect(options.getByRole("button")).toHaveCount(4, SETTLE);
  await options.getByRole("button", { name: "3 out of 4", exact: true }).click();
  await expect(options).toBeHidden(SETTLE);
  const display = slot(cell, "database-rating-display");
  await expect(display).toHaveAccessibleName("3 out of 4", SETTLE);
  await expect(display.locator(`svg[fill='${initial.color}']`)).toHaveCount(3);

  const edit = await editRatingForm(header);
  await expectRatingSettings(edit, initial);
  await setRating(edit, updated);
  await saveColumnForm(edit);
  await expect(display).toHaveAccessibleName("3 out of 5", SETTLE);
  await expect(display.locator(`svg[fill='${updated.color}']`)).toHaveCount(3);
  await expect(display.locator("svg[fill='none']")).toHaveCount(2);
  await expectRatingSettings(await editRatingForm(header), updated);
});

test("Escape keeps the selection and returns arrow navigation to the grid", async ({ page }) => {
  const { grid } = await openDemoGrid(page);
  const cell = (r: number, c: number) =>
    slot(grid, "database-cell").and(grid.locator(`[data-row='${r}'][data-col='${c}']`));
  const first = cell(0, 0);
  await first.click();
  await expectStays(async () => expect(await first.getAttribute("data-editing")).toBeNull());
  await first.click();
  const text = slot(page, "database-cell-multiline");
  await expect(text).toBeFocused();
  await text.fill("Uncommitted draft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await expect(first).toHaveText("First task");
  await expect(first).toHaveAttribute("data-selected", "true");
  await expect(slot(grid, "database-table")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(cell(0, 1)).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Enter");
  const input = slot(grid, "database-cell-input");
  await expect(input).toHaveValue("1");
  await input.fill("12");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(cell(0, 1)).toHaveText("1");
  await expect(slot(grid, "database-table")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(cell(1, 2)).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(cell(0, 1)).toHaveAttribute("data-selected", "true");
});

test("horizontal arrows reveal the next cell without scrolling behind a frozen column", async ({ page }) => {
  const { block, grid } = await openDemoGrid(page, [160, 320, 320, 320]);
  const title = await columnIdOf(headerNamed(grid, "Title"));
  await block.evaluate(
    (node, id) => window.__paneDocs!.a!.updateBlock(node.getAttribute("data-block-id")!, { frozenColumns: [id] }),
    title
  );
  const cell = (c: number) => slot(grid, "database-cell").and(grid.locator(`[data-row='0'][data-col='${c}']`));
  await expect(slot(grid, "database-table")).toHaveAttribute("data-frozen-count", "1");
  await cell(0).click();
  let previous = 0;
  for (const c of [1, 2, 3, 2, 1]) {
    await page.keyboard.press(c > previous ? "ArrowRight" : "ArrowLeft");
    previous = c;
    await expect(cell(c)).toHaveAttribute("data-selected", "true");
    const frozen = (await cell(0).boundingBox())!;
    const active = (await cell(c).boundingBox())!;
    const viewport = (await grid.boundingBox())!;
    expect(active.x).toBeGreaterThanOrEqual(frozen.x + frozen.width - ALIGNMENT_TOLERANCE);
    expect(active.x + active.width).toBeLessThanOrEqual(viewport.x + viewport.width + ALIGNMENT_TOLERANCE);
  }
});

test("the summary recalculates for filtered rows and can be cleared", async ({ page }) => {
  const { block, grid } = await openDemoGrid(page);
  const count = await columnIdOf(headerNamed(grid, "Count"));
  const title = await columnIdOf(headerNamed(grid, "Title"));
  const titleCells = cellsOf(grid, title);
  const summary = summaryOf(grid, count);
  await expect(titleCells).toHaveText(["First task", "Second task", "Third task"], SETTLE);
  await expect(summary).toHaveText("Calculate", SETTLE);
  await chooseSummary(summary, "sum");
  await expect(summary).toHaveText("Sum: 6", SETTLE);

  const filter = page.locator("[data-slot='popover-content']", { has: slot(page, "filter-builder") });
  const filterControl = slot(block, "database-filter");
  await filterControl.click();
  await slot(filter, "filter-add-condition").click();
  await slot(filter, "filter-column").click();
  await slot(page, "filter-column-option")
    .and(page.locator(`[data-column-id='${title}']`))
    .click();
  await slot(filter, "filter-operator").click();
  await slot(page, "filter-operator-option").and(page.locator("[data-operator='is']")).click();
  await slot(filter, "filter-value").fill("Second task");
  await slot(filter, "filter-apply").click();
  await expect(titleCells).toHaveText(["Second task"], SETTLE);
  await expect(summary).toHaveText("Sum: 2", SETTLE);

  await filterControl.click();
  await slot(filter, "filter-clear").click();
  await slot(filter, "filter-apply").click();
  await expect(titleCells).toHaveCount(3, SETTLE);
  await expect(summary).toHaveText("Sum: 6", SETTLE);
  await chooseSummary(summary, "none");
  await expect(summary).toHaveText("Calculate", SETTLE);
});

test("the summary footer stays horizontally aligned with its column when the grid scrolls", async ({ page }) => {
  const { grid } = await openDemoGrid(page, [COLUMN_WIDTH, COLUMN_WIDTH, COLUMN_WIDTH, COLUMN_WIDTH]);
  const header = headerNamed(grid, "Count");
  const count = await columnIdOf(header);
  const cell = cellsOf(grid, count).first();
  const summary = summaryOf(grid, count);
  await expect(summary).toBeVisible(SETTLE);
  const rectOf = (locator: Locator) =>
    locator.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    });
  const assertAligned = async () => {
    const [headerRect, cellRect, summaryRect] = await Promise.all([rectOf(header), rectOf(cell), rectOf(summary)]);
    expect(Math.abs(summaryRect.left - headerRect.left)).toBeLessThan(ALIGNMENT_TOLERANCE);
    expect(Math.abs(summaryRect.right - headerRect.right)).toBeLessThan(ALIGNMENT_TOLERANCE);
    expect(Math.abs(summaryRect.left - cellRect.left)).toBeLessThan(ALIGNMENT_TOLERANCE);
    expect(Math.abs(summaryRect.right - cellRect.right)).toBeLessThan(ALIGNMENT_TOLERANCE);
  };
  await grid.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await assertAligned();
  const before = await rectOf(summary);
  await grid.evaluate((element, distance) => {
    element.scrollLeft = distance;
  }, SCROLL_DISTANCE);
  await expect.poll(() => grid.evaluate((element) => element.scrollLeft)).toBe(SCROLL_DISTANCE);
  await expect
    .poll(async () => Math.abs(before.left - (await rectOf(summary)).left - SCROLL_DISTANCE))
    .toBeLessThan(ALIGNMENT_TOLERANCE);
  await assertAligned();
});
