import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, expectStays } from "./helpers";
import { cards, lane, openBoard, slot } from "./helpers/database-board";

async function snapshot(page: Page, tableId: string, titleId: string, statusId: string) {
  return page.evaluate(
    async ({ tableId, titleId, statusId }) => {
      const { page: result } = await window.__bridge!.snapshotTable(tableId, {});
      return result.rows.map((row) => ({ id: row.id, title: row.cells[titleId], status: row.cells[statusId] }));
    },
    { tableId, titleId, statusId }
  );
}

test("common board view refreshes its sibling and supports details, menu moves, history and lane creation", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, tableId, titleId, statusId } = await openBoard(page);
    await expect(cards(first, "todo")).toHaveText(["First task"], SETTLE);
    await lane(second, "doing").scrollIntoViewIfNeeded();
    await expect(cards(second, "doing")).toHaveText(["Third task"], SETTLE);
    await lane(first, "doing").scrollIntoViewIfNeeded();
    await expect(cards(first, "doing")).toHaveText(["Third task"], SETTLE);
    const initial = await snapshot(page, tableId, titleId, statusId);
    await cards(first, "todo").first().click();
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await expect(dialog).toContainText("First task");
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.mouse.move(1, 1);
    await cards(first, "todo").first().focus();
    await page.keyboard.press("Tab");
    const trigger = lane(first, "todo").locator(slot("board-move"));
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "doing", exact: true }).click();
    await expect(cards(first, "doing")).toHaveText(["Third task", "First task"], SETTLE);
    await expect(cards(second, "doing")).toHaveText(["Third task", "First task"], SETTLE);
    await expect
      .poll(
        async () => (await snapshot(page, tableId, titleId, statusId)).find((r) => r.title === "First task")?.status,
        SETTLE
      )
      .toEqual(initial.find((r) => r.title === "Third task")?.status);
    await first.locator(slot("database-undo")).click();
    await expect(cards(first, "todo")).toHaveText(["First task"], SETTLE);
    await lane(second, "doing").scrollIntoViewIfNeeded();
    await expect(cards(second, "doing")).toHaveText(["Third task"], SETTLE);
    await first.locator(slot("database-redo")).click();
    await expect(cards(first, "doing")).toHaveText(["Third task", "First task"], SETTLE);
    await lane(first, "doing").locator(slot("board-add")).click();
    await expect(cards(first, "doing")).toHaveCount(3, SETTLE);
    await lane(second, "doing").scrollIntoViewIfNeeded();
    await expect(cards(second, "doing")).toHaveCount(3, SETTLE);
    const after = await snapshot(page, tableId, titleId, statusId);
    expect(after).toHaveLength(4);
    expect(after.find((r) => !initial.some((old) => old.id === r.id))?.status).toEqual(
      initial.find((r) => r.title === "Third task")?.status
    );
  } finally {
    await context.close();
  }
});

test("a menu move reveals an unloaded lane and inserts after its tenth card, before its eleventh", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, tableId, titleId, statusId } = await openBoard(page);
    await expect(cards(first, "todo")).toHaveCount(1, SETTLE);
    await first.locator(slot("board-lanes")).evaluate((element) => {
      element.style.maxWidth = "245px";
      element.scrollLeft = 0;
    });
    await page.evaluate(
      async ({ tableId, titleId, statusId }) => {
        const bridge = window.__bridge!;
        const { page } = await bridge.snapshotTable(tableId, {});
        const status = page.rows.find((row) => row.cells[titleId] === "Third task")!.cells[statusId];
        await bridge.batchRows(
          tableId,
          {
            ops: Array.from({ length: 11 }, (_, i) => ({
              op: "create" as const,
              row: { [titleId]: `Card ${i + 2}`, [statusId]: status },
              beforeRowId: null,
            })),
          },
          { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
        );
      },
      { tableId, titleId, statusId }
    );
    await expect(lane(first, "doing").locator(slot("board-count"))).toHaveText("12", SETTLE);
    await expectStays(async () => expect(cards(first, "doing")).toHaveCount(0));
    await lane(first, "todo").locator(slot("board-move")).click();
    await page.getByRole("button", { name: "doing", exact: true }).click();
    await expect(lane(first, "doing").locator(slot("board-count"))).toHaveText("13", SETTLE);
    await expect(cards(first, "doing")).toHaveCount(10, SETTLE);
    await lane(first, "doing")
      .locator(slot("board-scroll"))
      .evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
    await expect(cards(first, "doing")).toHaveCount(13, SETTLE);
    expect((await cards(first, "doing").allTextContents()).slice(9)).toEqual([
      "Card 10",
      "First task",
      "Card 11",
      "Card 12",
    ]);
  } finally {
    await context.close();
  }
});

test("an external update preserves the scrolled card anchor and keyboard focus", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, tableId, titleId, statusId } = await openBoard(page);
    await page.evaluate(
      async ({ tableId, titleId, statusId }) => {
        const bridge = window.__bridge!;
        const { page } = await bridge.snapshotTable(tableId, {});
        const status = page.rows.find((row) => row.cells[titleId] === "Third task")!.cells[statusId];
        await bridge.batchRows(
          tableId,
          {
            ops: Array.from({ length: 15 }, (_, i) => ({
              op: "create" as const,
              row: { [titleId]: `Card ${i + 2}`, [statusId]: status },
              beforeRowId: null,
            })),
          },
          { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
        );
      },
      { tableId, titleId, statusId }
    );
    const doing = lane(first, "doing");
    const scroll = doing.locator(slot("board-scroll"));
    await expect(doing.locator(slot("board-count"))).toHaveText("16", SETTLE);
    await scroll.scrollIntoViewIfNeeded();
    await scroll.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(cards(first, "doing")).toHaveCount(16, SETTLE);
    expect(await scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const anchorId = await scroll.evaluate((element) => {
      const viewport = element.getBoundingClientRect();
      const visible = Array.from(
        element.querySelectorAll<HTMLButtonElement>("[data-slot='docblocks/board-card']")
      ).find(
        (card, index) =>
          index > 0 &&
          card.getBoundingClientRect().top >= viewport.top &&
          card.getBoundingClientRect().bottom <= viewport.bottom
      );
      visible?.focus({ preventScroll: true });
      return visible?.dataset.rowId;
    });
    expect(anchorId).toBeTruthy();
    const anchor = doing.locator(`${slot("board-card")}[data-row-id='${anchorId}']`);
    await expect(anchor).toBeFocused();
    const top = await anchor.evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        element.closest("[data-slot='docblocks/board-scroll']")!.getBoundingClientRect().top
    );
    await page.evaluate(
      async ({ tableId, titleId, anchorId }) => {
        await window.__bridge!.batchRows(
          tableId,
          { ops: [{ op: "update", rowId: anchorId!, cells: { [titleId]: "Updated anchor" } }] },
          { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
        );
      },
      { tableId, titleId, anchorId }
    );
    await expect(anchor).toHaveText("Updated anchor", SETTLE);
    await expect(doing.locator(slot("board-count"))).toHaveText("16", SETTLE);
    await expect(cards(first, "doing")).toHaveCount(16, SETTLE);
    await expect(anchor).toBeFocused(SETTLE);
    await expect
      .poll(
        async () =>
          anchor.evaluate(
            (element) =>
              element.getBoundingClientRect().top -
              element.closest("[data-slot='docblocks/board-scroll']")!.getBoundingClientRect().top
          ),
        SETTLE
      )
      .toBeCloseTo(top, 0);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Row details" });
    await expect(dialog).toContainText("Updated anchor", SETTLE);
    await page.keyboard.press("Escape");
    await expectStays(async () => expect(dialog).toHaveCount(0));
  } finally {
    await context.close();
  }
});

test("dragging a card between visible lanes moves it without opening details", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { first, second, tableId, titleId, statusId } = await openBoard(page);
    await expect(cards(first, "todo")).toHaveText(["First task"], SETTLE);
    await expect(cards(first, "doing")).toHaveText(["Third task"], SETTLE);
    const initial = await snapshot(page, tableId, titleId, statusId);
    const source = cards(first, "todo").first();
    const target = cards(first, "doing").first();
    await source.scrollIntoViewIfNeeded();
    await target.scrollIntoViewIfNeeded();
    const container = lane(first, "todo").locator(slot("board-card-container")).first();
    const move = container.locator(slot("board-move"));
    await page.mouse.move(1, 1);
    await expect(move).toHaveCSS("opacity", "0");
    const from = await container.boundingBox();
    const to = await target.boundingBox();
    expect(from).not.toBeNull();
    expect(to).not.toBeNull();
    // The lower right padding belongs to the same drag surface as the title.
    await page.mouse.move(from!.x + from!.width - 7, from!.y + from!.height - 6);
    await expect(move).toHaveCSS("opacity", "1");
    expect(await container.boundingBox()).toEqual(from);
    await page.mouse.down();
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height * 0.25, { steps: 20 });
    const surface = await source.evaluate((el) => getComputedStyle(el.parentElement!).backgroundColor);
    await expect(page.locator(slot("board-drag-ghost"))).toHaveCSS("background-color", surface);
    await expect(lane(first, "doing")).toHaveAttribute("data-drop-target", "true");
    await expect(lane(first, "doing").locator("header")).toHaveCSS("background-color", "rgb(147, 180, 242)");
    await page.mouse.up();
    await expect(first.locator("[data-drop-target]")).toHaveCount(0);
    await expectStays(async () => expect(page.getByRole("dialog", { name: "Row details" })).toHaveCount(0));
    await expect(cards(first, "doing")).toHaveText(["First task", "Third task"], SETTLE);
    await lane(second, "doing").scrollIntoViewIfNeeded();
    await expect(cards(second, "doing")).toHaveText(["First task", "Third task"], SETTLE);
    const after = await snapshot(page, tableId, titleId, statusId);
    expect(after.find((r) => r.title === "First task")?.status).toEqual(
      initial.find((r) => r.title === "Third task")?.status
    );
    expect(after.findIndex((r) => r.title === "First task")).toBeLessThan(
      after.findIndex((r) => r.title === "Third task")
    );
  } finally {
    await context.close();
  }
});
