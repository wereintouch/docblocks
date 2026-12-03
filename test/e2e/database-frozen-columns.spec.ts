// The frozen columns' stand over the block's `frozenColumns` attr: the
// manager's pin / unpin's commits (the frozen / unfrozen's lists' split),
// the sticky's left's offsets over the pin order, the opaque's background
// + the separator's shadow (one strip gated by the horizontal scroll
// position), and the group's re-order's stand (the frozen group's order
// never leaves the group).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** The table's fresh schema: seven text columns (the horizontal
 * overflow's stand — the grid's width over the page's column's width) +
 * the database block's insert. */
async function seedFrozenTable(page: Page): Promise<{ blockId: string; columnIds: string[] }> {
  return page.evaluate(async () => {
    const bridge = window.__bridge!;
    const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
    const table = await bridge.createTable({ name: "Frozen" }, ctx());
    const tableId = table.result.id;
    const ids: string[] = [];
    for (const [position, name] of ["W", "X", "Y", "Z", "Aa", "Bb", "Cc"].entries()) {
      const column = await bridge.createColumn(
        tableId,
        { column: { name, type: "text", position, nullable: true } },
        ctx()
      );
      ids.push(column.result.id);
    }
    await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [ids[0]!]: "one" }, beforeRowId: null }] }, ctx());
    const dbId = window.__paneDocs!.a!.insertBlock("database", { tableId, columnOrder: ids });
    return { blockId: dbId, columnIds: ids };
  });
}

/** The header's visible order (the cells' column ids). */
function headerOrderOf(page: Page): Promise<string[]> {
  return page
    .locator("[data-slot='docblocks/database-header-cell']")
    .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-column-id") ?? ""));
}

/** The block's `frozenColumns` attr over the pane's doc's read. */
async function blockFrozen(page: Page, blockId: string): Promise<string[] | null> {
  return page.evaluate(
    (id) =>
      ((window.__paneDocs!.a!.toJSON().blocks[id]?.attrs as Record<string, unknown> | undefined)?.frozenColumns ??
        null) as string[] | null,
    blockId
  );
}

test("the pin's stand (the sticky's offsets, the opaque's background, the manager's lists' split, the group's re-order, the unpin's restore)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", "db-frozen-" + Math.random().toString(36).slice(2, 8));
    const { blockId, columnIds } = await seedFrozenTable(a);
    const [w, x, y, z] = columnIds as [string, string, string, string];
    await expect(a.locator("[data-slot='docblocks/database-grid']")).toHaveCount(1, SETTLE);
    await expect.poll(() => headerOrderOf(a), SETTLE).toEqual(columnIds);

    const pin = (columnId: string) =>
      a.locator(`[data-slot='docblocks/database-column-pin'][data-column-id='${columnId}']`);
    const headerOf = (columnId: string) =>
      a.locator(`[data-slot='docblocks/database-header-cell'][data-column-id='${columnId}']`);
    const cellOf = (columnId: string) =>
      a.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`).first();

    // The pin's commit over the manager's row: the column lands at the
    // frozen group's head (the pin order), the sticky's left's zero, the
    // opaque's background's stand (the scroll's stand over the unfrozen's
    // cells).
    await a.locator("[data-slot='docblocks/database-columns']").click();
    const content = a.locator("[data-slot='docblocks/database-columns-content']");
    await expect(content).toBeVisible(SETTLE);
    await pin(x).click();
    await expect.poll(() => headerOrderOf(a), SETTLE).toEqual([x, w, y, z, ...columnIds.slice(4)]);
    await expect.poll(() => blockFrozen(a, blockId), SETTLE).toEqual([x]);
    expect(await headerOf(x!).evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    expect(await headerOf(x!).evaluate((el) => getComputedStyle(el).left)).toBe("0px");
    expect(await cellOf(x!).evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    expect(await cellOf(x!).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    // The unfrozen's cell stands the stand (the sticky's absent's parity).
    expect(await cellOf(w!).evaluate((el) => getComputedStyle(el).position)).not.toBe("sticky");

    // The second's pin: the pin order's append (the frozen's group's tail),
    // the cumulative left's offset over the preceding group's width, and
    // the separator's shadow's move to the group's last's cell.
    await pin(w).click();
    await expect.poll(() => headerOrderOf(a), SETTLE).toEqual([x, w, y, z, ...columnIds.slice(4)]);
    await expect.poll(() => blockFrozen(a, blockId), SETTLE).toEqual([x, w]);
    expect(await headerOf(w!).evaluate((el) => getComputedStyle(el).left)).toBe("160px");
    // The separator's shadow stands one strip along the frozen edge, gated
    // by the horizontal scroll position: the leftmost position stands none
    // even under the horizontal overflow; the first scrolled position
    // stands it over the whole grid's height.
    const scroller = a.locator("[data-slot='docblocks/database-grid']");
    const shadow = a.locator("[data-slot='docblocks/database-frozen-shadow']");
    expect(await cellOf(w!).evaluate((el) => getComputedStyle(el).boxShadow)).toBe("none");
    expect(await cellOf(x!).evaluate((el) => getComputedStyle(el).boxShadow)).toBe("none");
    await expect(shadow).toHaveCount(0);
    await scroller.evaluate((el) => {
      el.scrollLeft = 120;
    });
    await expect(shadow).toHaveCount(1, SETTLE);
    expect(await shadow.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
    expect(await shadow.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    expect(await shadow.evaluate((el) => el.getBoundingClientRect().width)).toBe(320);
    expect(await shadow.evaluate((el) => el.getBoundingClientRect().height)).toBe(
      await scroller.evaluate((el) =>
        Math.min(
          el.clientHeight,
          el.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")?.offsetHeight ?? 0
        )
      )
    );
    await scroller.evaluate((el) => {
      el.scrollLeft = 0;
    });
    await expect(shadow).toHaveCount(0, SETTLE);

    // The manager's lists' split: the pinned's rows stand over the frozen's
    // list (the pinned's mark), the rest over the unfrozen's.
    await expect(pin(x)).toHaveAttribute("data-pinned", "true");
    await expect(a.locator(`[data-slot='docblocks/database-column-visibility'][data-column-id='${y}']`)).toBeVisible();

    // The frozen group's re-order (the grip's keyboard's move stands within
    // the group — the unfrozen's order stays intact).
    const grip = (columnId: string) =>
      a.locator(`[data-slot='docblocks/database-column-move'][data-column-id='${columnId}']`);
    await grip(w).focus();
    await a.keyboard.press("ArrowUp");
    await expect.poll(() => headerOrderOf(a), SETTLE).toEqual([w, x, y, z, ...columnIds.slice(4)]);
    await expect.poll(() => blockFrozen(a, blockId), SETTLE).toEqual([w, x]);
    expect(await headerOf(x!).evaluate((el) => getComputedStyle(el).left)).toBe("160px");

    // The unpin's restore: the column returns to its column-order's slot
    // (the unfrozen's group's stand), the sticky's stand stands off — the
    // remaining's frozen's stand is intact.
    await pin(w).click();
    await expect.poll(() => headerOrderOf(a), SETTLE).toEqual([x, w, y, z, ...columnIds.slice(4)]);
    await expect.poll(() => blockFrozen(a, blockId), SETTLE).toEqual([x]);
    expect(await cellOf(w!).evaluate((el) => getComputedStyle(el).position)).not.toBe("sticky");
    expect(await cellOf(x!).evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
  } finally {
    await context.close();
  }
});
