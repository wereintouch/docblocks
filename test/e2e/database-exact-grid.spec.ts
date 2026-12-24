import { expect, test } from "@playwright/test";

import { SETTLE, editorContext, expectStays, openPane } from "./helpers";

test("an exact integer survives keyboard entry, replay and undo without binary rounding", async ({ browser }) => {
  const context = await editorContext(browser);
  const page = await context.newPage();
  try {
    await openPane(page, "a", `exact-${crypto.randomUUID()}`, { light: true });
    const initial = "9007199254740993";
    const { tableId, columnId } = await page.evaluate(async (value) => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const tableId = (await bridge.createTable({ name: "Exact" }, ctx())).result.id;
      // Text storage keeps the test adapter's wire bytes independent of the classic numeric codec.
      const columnId = (
        await bridge.createColumn(
          tableId,
          {
            column: { name: "Units", type: "text", position: 0, nullable: true },
          },
          ctx()
        )
      ).result.id;
      await bridge.batchRows(
        tableId,
        { ops: [{ op: "create", row: { [columnId]: value }, beforeRowId: null }] },
        ctx()
      );
      bridge.openProjection = async (projection) => ({
        ...bridge,
        describeProtocol: async () => ({ ...(await bridge.describeProtocol()), projection }),
        snapshotTable: async (id, query) => {
          const snapshot = await bridge.snapshotTable(id, query);
          snapshot.columns[0]!.type = "integer";
          return snapshot;
        },
        subscribeTable: (id, input, observer) =>
          bridge.subscribeTable(id, input, {
            ...observer,
            ready: (info) => observer.ready({ ...info, protocol: { ...info.protocol, projection } }),
          }),
      });
      window.__paneDocs!.a!.insertBlock("database", { tableId });
      return { tableId, columnId };
    }, initial);
    const cell = page.locator(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`).first();
    const stored = () =>
      page.evaluate(
        async ({ tableId, columnId }) => {
          const snapshot = await window.__bridge!.snapshotTable(tableId, {});
          return snapshot.page.rows[0]!.cells[columnId];
        },
        { tableId, columnId }
      );
    const edit = async (text: string) => {
      await cell.dblclick();
      const input = page.locator("[data-slot='docblocks/database-cell-input']");
      await input.selectText();
      await input.pressSequentially(text);
      await input.press("Enter");
      await expect(input).toHaveCount(0);
    };
    await expect(cell).toHaveText(initial, SETTLE);
    await edit("1.2");
    await expectStays(async () => expect(await stored()).toBe(initial));
    const next = "9223372036854775807";
    await edit(next);
    await expect.poll(stored, SETTLE).toBe(next);
    await expect(cell).toHaveText(next, SETTLE);
    await page.locator("[data-slot='docblocks/database-undo']").click();
    await expect.poll(stored, SETTLE).toBe(initial);
    await expect(cell).toHaveText(initial, SETTLE);
  } finally {
    await context.close();
  }
});
