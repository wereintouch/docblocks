import { type Page, expect, test } from "@playwright/test";
import type { BoardExtension } from "docblocks-react-ui";

import { SETTLE, editorContext, expectStays } from "./helpers";
import { cards, lane, openBoardDemo, slot } from "./helpers/database-board";

declare global {
  interface Window {
    __menuGate?: {
      releaseCatalog(): void;
      releaseBoard(): void;
      checking: boolean;
      moves: Parameters<BoardExtension["moveCard"]>[1][];
    };
  }
}

async function openMenu(page: Page, sorted: boolean) {
  await page.setViewportSize({ width: 1600, height: 1500 });
  const seed = await openBoardDemo(page);
  const id = await page.evaluate(
    async ({ tableId, titleId, statusId, doing, sorted }) => {
      const bridge = window.__bridge!;
      const ctx = () => ({ issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() });
      const exact = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
      const views = exact.extensions!.views!;
      const { common } = await views.listViews(tableId);
      await exact.batchRows(
        tableId,
        {
          ops: Array.from({ length: 11 }, (_, i) => ({
            op: "create" as const,
            row: { [titleId]: `Card ${i + 2}`, [statusId]: doing },
            beforeRowId: null,
          })),
        },
        ctx()
      );
      await views.saveView(
        tableId,
        common.id,
        {
          expectedRevision: common.revision,
          name: common.name,
          config: {
            ...common.config,
            kind: "kanban",
            sort: sorted ? [{ fieldId: titleId, direction: "asc" }] : [],
            board: { ...common.config.board, titleColumnId: titleId, groupColumnId: statusId, fieldIds: [statusId] },
          },
        },
        ctx()
      );
      const gate: NonNullable<Window["__menuGate"]> = {
        releaseCatalog: () => undefined,
        releaseBoard: () => undefined,
        checking: false,
        moves: [],
      };
      window.__menuGate = gate;
      const catalog = new Promise<void>((done) => {
        gate.releaseCatalog = done;
      });
      const check = new Promise<void>((done) => {
        gate.releaseBoard = done;
      });
      const open = bridge.openProjection!;
      bridge.openProjection = async function (...args) {
        const handle = await open.apply(this, args);
        const board = handle.extensions!.board!;
        let delivered = false;
        return {
          ...handle,
          async resolveRowDisplay(...params) {
            const labels = await handle.resolveRowDisplay(...params);
            if (Object.hasOwn(labels, doing)) {
              await catalog;
              delivered = true;
            }
            return labels;
          },
          extensions: {
            ...handle.extensions,
            board: {
              ...board,
              async snapshotBoard(...params) {
                const result = await board.snapshotBoard(...params);
                if (delivered && !gate.checking) {
                  gate.checking = true;
                  await check;
                }
                return result;
              },
              async moveCard(...params) {
                gate.moves.push(params[1]);
                return board.moveCard(...params);
              },
            },
          },
        };
      };
      return window.__paneDocs!.a!.insertBlock("database", { tableId });
    },
    { ...seed, sorted }
  );
  const block = page.locator(`[data-block-id='${id}']`);
  const card = cards(block, "todo").first();
  await expect(card).toContainText("Unavailable", SETTLE);
  await expect(cards(block, "doing")).toHaveCount(10, SETTLE);
  const anchorRowId = await cards(block, "doing").last().getAttribute("data-row-id");
  const rowId = await card.getAttribute("data-row-id");
  const cardId = await card.getAttribute("id");
  await lane(block, "todo").locator(slot("board-move")).click();
  const destination = page.getByRole("button", { name: "doing", exact: true });
  await expect(destination).toBeVisible();
  await page.evaluate(() => window.__menuGate!.releaseCatalog());
  await expect.poll(() => page.evaluate(() => window.__menuGate!.checking), SETTLE).toBe(true);
  await expect(destination).toBeVisible();
  await expect(card).toContainText("Status: todo");
  await expect(card).toHaveAttribute("id", cardId!);
  return { ...seed, destination, block, card, cardId, rowId, anchorRowId };
}

for (const sorted of [false, true]) {
  test(`catalog loading keeps the move menu and sends one ${sorted ? "sorted" : "anchored"} move`, async ({
    browser,
  }) => {
    const context = await editorContext(browser);
    try {
      const page = await context.newPage();
      const { destination, block, card, cardId, rowId, doing, anchorRowId } = await openMenu(page, sorted);
      await page.evaluate(() => window.__menuGate!.releaseBoard());
      await expectStays(async () => {
        await expect(destination).toBeVisible();
        await expect(card).toHaveAttribute("id", cardId!);
      });
      await destination.click();
      await expect(lane(block, "doing").locator(slot("board-count"))).toHaveText("13", SETTLE);
      const placement = sorted ? { mode: "keepOrder" } : { mode: "after", anchorRowId };
      await expectStays(async () => {
        const moves = await page.evaluate(() => window.__menuGate!.moves);
        expect(moves).toHaveLength(1);
        expect(moves[0]).toMatchObject({ rowId, toLane: doing });
        expect(moves[0]!.placement).toEqual(placement);
      });
    } finally {
      await context.close();
    }
  });
}

test("a real row change cancels a move awaiting catalog confirmation", async ({ browser }) => {
  const context = await editorContext(browser);
  try {
    const page = await context.newPage();
    const { destination, card, rowId, titleId, tableId } = await openMenu(page, false);
    await destination.click();
    await page.evaluate(
      async ({ rowId, titleId, tableId }) => {
        await window.__bridge!.batchRows(
          tableId,
          { ops: [{ op: "update", rowId: rowId!, cells: { [titleId]: "Changed" } }] },
          { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
        );
      },
      { rowId, titleId, tableId }
    );
    await expect(card).toContainText("Changed", SETTLE);
    await page.evaluate(() => window.__menuGate!.releaseBoard());
    await expectStays(async () => {
      await expect(destination).toHaveCount(0);
      await expect(card).toContainText("Changed");
      expect(await page.evaluate(() => window.__menuGate!.moves)).toEqual([]);
    });
  } finally {
    await context.close();
  }
});
