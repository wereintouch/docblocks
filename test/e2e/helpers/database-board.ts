import { type Locator, type Page, expect } from "@playwright/test";

import { openPane } from "./harness";
import { RELAY, SETTLE } from "./wire";

const slot = (name: string) => `[data-slot='docblocks/${name}']`;

type BoardSeed = { tableId: string; titleId: string; statusId: string; doing: string; todo: string };

async function openBoardDemo(page: Page): Promise<BoardSeed> {
  const room = `db-board-${crypto.randomUUID()}`;
  await openPane(page, "a", room, { url: `/?client=a&syncUrl=${RELAY}/${room}&views=1` });
  let seed: BoardSeed | null = null;
  await expect
    .poll(async () => {
      seed = await page.evaluate(async () => {
        const bridge = window.__bridge;
        if (!bridge) return null;
        const demo = (await bridge.listTables()).find(({ name }) => name === "Demo");
        if (!demo) return null;
        const snapshot = await bridge.snapshotTable(demo.id, {});
        const title = snapshot.columns.find(({ name }) => name === "Title");
        const status = snapshot.columns.find(({ name }) => name === "Status");
        if (!title || !status || snapshot.page.rows.length !== 3) return null;
        const doing = snapshot.page.rows.find((row) => row.cells[title.id] === "Third task")?.cells[status.id];
        const todo = snapshot.page.rows.find((row) => row.cells[title.id] === "First task")?.cells[status.id];
        if (typeof doing !== "string" || typeof todo !== "string") return null;
        return { tableId: demo.id, titleId: title.id, statusId: status.id, doing, todo };
      });
      return seed;
    }, SETTLE)
    .not.toBeNull();
  return seed!;
}

async function openBoard(page: Page, prepare?: (seed: BoardSeed) => Promise<void>) {
  const seed = await openBoardDemo(page);
  if (prepare) await prepare(seed);
  const ids = await page.evaluate((tableId) => {
    const doc = window.__paneDocs!.a!;
    return [doc.insertBlock("database", { tableId }), doc.insertBlock("database", { tableId })];
  }, seed.tableId);
  const first = page.locator(`[data-block-id='${ids[0]}']`);
  const second = page.locator(`[data-block-id='${ids[1]}']`);
  await expect(first.locator(slot("board-kanban"))).toBeVisible(SETTLE);
  await expect(second.locator(slot("board-kanban"))).toBeVisible(SETTLE);
  await first.locator(slot("board-kanban")).click();
  await first.locator(slot("board-group-option")).getByText("Status", { exact: true }).click();
  await first.locator(slot("board-settings-trigger")).click();
  await page.locator(slot("board-title")).getByRole("button", { name: "Title", exact: true }).click();
  await page.locator(slot("board-detail-fields")).getByRole("checkbox", { name: "Title", exact: true }).check();
  await page.locator(slot("board-settings-popover")).getByRole("button", { name: "Apply" }).click();
  await first.locator(slot("database-view-save")).click();
  await expect(first.locator(slot("database-view-dirty"))).toBeHidden(SETTLE);
  await expect(second.locator(slot("board-settings-trigger"))).toBeVisible(SETTLE);
  return { ...seed, first, second };
}

function lane(block: Locator, name: string) {
  return block.locator(slot("board-lane")).filter({ has: block.page().getByTitle(name, { exact: true }) });
}

function cards(block: Locator, name: string) {
  return lane(block, name).locator(slot("board-card"));
}

export { cards, lane, openBoard, openBoardDemo, slot };
export type { BoardSeed };
