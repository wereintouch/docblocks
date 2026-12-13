import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, expectStays } from "./helpers";
import { type BoardSeed, cards, lane, openBoard, slot } from "./helpers/database-board";

declare global {
  interface Window {
    __boardGate?: {
      armed: boolean;
      doing: string;
      todo: string;
      pending: { kind: string; release: () => void }[];
      delivered: string[];
    };
  }
}

async function prepareBoard(page: Page, seed: BoardSeed) {
  await page.evaluate(async ({ tableId, titleId, statusId, doing, todo }) => {
    const bridge = window.__bridge!;
    await bridge.batchRows(
      tableId,
      {
        ops: Array.from({ length: 11 }, (_, i) => ({
          op: "create" as const,
          row: { [titleId]: `Card ${i + 2}`, [statusId]: doing },
          beforeRowId: null,
        })),
      },
      { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
    );
    const gate = {
      armed: false,
      doing,
      todo,
      pending: [] as { kind: string; release: () => void }[],
      delivered: [] as string[],
    };
    window.__boardGate = gate;
    const open = bridge.openProjection!;
    bridge.openProjection = async function (...args) {
      const projected = await open.apply(this, args);
      const board = projected.extensions?.board;
      if (!board) return projected;
      return {
        ...projected,
        extensions: {
          ...projected.extensions,
          board: {
            ...board,
            async readLane(...readArgs) {
              const result = await board.readLane(...readArgs);
              const input = readArgs[1];
              const kind =
                input.key === gate.todo ? "todo" : input.key === gate.doing && input.cursor ? "continuation" : "other";
              if (gate.armed && kind !== "other") {
                await new Promise<void>((release) => gate.pending.push({ kind, release }));
                gate.delivered.push(kind);
              }
              return result;
            },
          },
        },
      };
    };
  }, seed);
}

async function release(page: Page, kind: string) {
  await expect
    .poll(() => page.evaluate((k) => window.__boardGate!.pending.filter((p) => p.kind === k).length, kind), SETTLE)
    .toBe(2);
  await page.evaluate((k) => {
    const gate = window.__boardGate!;
    for (const pending of gate.pending.filter((p) => p.kind === k)) pending.release();
    gate.pending = gate.pending.filter((p) => p.kind !== k);
  }, kind);
  await expect
    .poll(() => page.evaluate((k) => window.__boardGate!.delivered.filter((value) => value === k).length, kind), SETTLE)
    .toBe(2);
}

for (const order of ["continuation-first", "todo-first"] as const) {
  test(`refresh preserves focus and scroll with ${order} delivery`, async ({ browser }) => {
    const context = await editorContext(browser);
    try {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1600, height: 1800 });
      const { first, second, tableId, titleId } = await openBoard(page, (seed) => prepareBoard(page, seed));
      for (const block of [second, first]) {
        await expect(cards(block, "todo")).toHaveCount(1, SETTLE);
        const scroll = lane(block, "doing").locator(slot("board-scroll"));
        await scroll.scrollIntoViewIfNeeded();
        await expect(cards(block, "doing")).toHaveCount(10, SETTLE);
        await scroll.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expect(cards(block, "doing")).toHaveCount(12, SETTLE);
      }
      const scroll = lane(first, "doing").locator(slot("board-scroll"));
      const rowId = await cards(first, "doing").nth(10).getAttribute("data-row-id");
      expect(rowId).toBeTruthy();
      const anchor = cards(first, "doing").locator(`:scope[data-row-id='${rowId}']`);
      await anchor.focus();
      await expect(anchor).toBeFocused();
      expect(await scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      const offset = () =>
        anchor.evaluate(
          (element) =>
            element.getBoundingClientRect().top -
            element.closest("[data-slot='docblocks/board-scroll']")!.getBoundingClientRect().top
        );
      const initialOffset = await offset();
      await page.evaluate(
        async ({ tableId, titleId, rowId }) => {
          window.__boardGate!.armed = true;
          await window.__bridge!.batchRows(
            tableId,
            { ops: [{ op: "update", rowId: rowId!, cells: { [titleId]: "Updated anchor" } }] },
            { issuedAt: new Date().toISOString(), operationId: crypto.randomUUID() }
          );
        },
        { tableId, titleId, rowId }
      );
      await expect
        .poll(
          () => page.evaluate(() => window.__boardGate!.pending.filter((p) => p.kind === "continuation").length),
          SETTLE
        )
        .toBe(2);
      await expect
        .poll(() => page.evaluate(() => window.__boardGate!.pending.filter((p) => p.kind === "todo").length), SETTLE)
        .toBe(2);
      const firstKind = order === "todo-first" ? "todo" : "continuation";
      await release(page, firstKind);
      for (const block of [first, second]) {
        if (firstKind === "todo") {
          await expect(cards(block, "todo")).toHaveCount(1, SETTLE);
          await expect(cards(block, "doing")).toHaveCount(12);
        } else {
          await expect(cards(block, "doing")).toHaveCount(12, SETTLE);
        }
      }
      await release(page, firstKind === "todo" ? "continuation" : "todo");
      for (const block of [first, second]) {
        await expect(cards(block, "todo")).toHaveCount(1, SETTLE);
        await expect(cards(block, "doing")).toHaveCount(12, SETTLE);
        await expect(cards(block, "doing").locator(`:scope[data-row-id='${rowId}']`)).toHaveText(
          "Updated anchor",
          SETTLE
        );
      }
      await expect(anchor).toBeFocused(SETTLE);
      await expect.poll(offset, SETTLE).toBeCloseTo(initialOffset, 0);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Row details" });
      await expect(dialog).toContainText("Updated anchor", SETTLE);
      await page.keyboard.press("Escape");
      await expectStays(async () => expect(dialog).toHaveCount(0));
      await expect(anchor).toBeFocused();
    } finally {
      await context.close();
    }
  });
}
