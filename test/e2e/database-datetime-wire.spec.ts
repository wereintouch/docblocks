// The datetime cell's wire forms' stand: the commit's wire instant (the
// UTC's `YYYY-MM-DDTHH:mm:ssZ` over the entered local calendar — the
// browser's tz is the only context the wire carries) and the backend's
// wire instants (the ISO 8601 `Z` / `±HH:MM` offset — the engine's
// `Date`'s parse, the local-calendar's label) stand the display over the
// pane's bridge; the legacy's offsetless stand keeps the local calendar's
// label; the invalid's text stands the empty's cell. The paste's
// validation admits only the ISO's shapes (the locale's form's stand is
// skipped, the ISO's instant's normalize over the write).
import { type Locator, type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

/** The wire instant's local-calendar's label (the engine's `Date`'s
 * parse's mirror: the UI locale's medium date + the short time; the
 * midnight zero stands the date only). The whitespace normalizes over
 * Playwright's text's stand. */
function localLabelOf(raw: string): string {
  // The date-only's stand is the local calendar day (the date-fns parse's
  // stand), not the UTC's midnight's instant.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const d = dateOnly
    ? new Date(Number(raw.slice(0, 4)), Number(raw.slice(5, 7)) - 1, Number(raw.slice(8, 10)))
    : new Date(raw);
  const hasTime = !dateOnly && (d.getHours() !== 0 || d.getMinutes() !== 0 || d.getSeconds() !== 0);
  const label = new Intl.DateTimeFormat(
    "en",
    hasTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }
  ).format(d);
  return label.replace(/\s+/g, " ");
}

/** The wire instant's committed's canonical form (the paste's normalize's
 * mirror over the engine's `Date`'s parse — the UTC's instant form, the
 * fractional's seconds' truncation). */
function utcInstantOf(raw: string): string {
  return `${new Date(raw).toISOString().slice(0, 19)}Z`;
}

/** The bridge's row's cell's value (the wire's read). */
async function wireValue(page: Page, tableId: string, columnId: string, rowIndex: number): Promise<unknown> {
  return page.evaluate(
    async ({ tableId, columnId, rowIndex }) => {
      const page_ = await window.__bridge!.snapshotTable(tableId, {});
      return page_.page.rows[rowIndex]?.cells[columnId] ?? null;
    },
    { tableId, columnId, rowIndex }
  );
}

/** The plain-text's paste's dispatch over the cell (the table root's
 * handler's catch — the headless engine's no-synthesize's stand). The
 * plain Event + the defined clipboardData stand the synthetic paste over
 * every engine (Firefox's ClipboardEvent constructor takes no data). */
async function pastePlainText(cell: Locator, text: string): Promise<void> {
  await cell.evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    el.dispatchEvent(event);
  }, text);
}

test("the wire's instants' stand (the `Z` / the offset's / the fractional's parse over the local-calendar's label; the invalid's empty)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", "db-datetime-wire-" + Math.random().toString(36).slice(2, 8));

    // A fresh table: the datetime column + seven rows over the wire's forms
    // (each create stands the append's order — one batch).
    const { tableId, atColId } = await a.evaluate(async () => {
      const bridge = window.__bridge!;
      const ctx = () => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });
      const table = await bridge.createTable({ name: "Datetime wire" }, ctx());
      const tableId = table.result.id;
      const column = await bridge.createColumn(
        tableId,
        { column: { name: "At", type: "timestamptz", position: 0, nullable: true } },
        ctx()
      );
      const atColId = column.result.id;
      const values = [
        "2026-03-10",
        "2026-03-10T18:00",
        "2026-03-10T18:00:05",
        "2026-03-10T18:00:00Z",
        "2026-03-10T15:00:00-03:00",
        "2026-03-10T18:00:00.250Z",
        "not-a-date",
      ];
      await bridge.batchRows(
        tableId,
        { ops: values.map((value) => ({ op: "create", row: { [atColId]: value }, beforeRowId: null })) },
        ctx()
      );
      return { tableId, atColId };
    });
    await a.evaluate((tableId) => window.__paneDocs!.a!.insertBlock("database", { tableId }), tableId);

    const cell = (index: number) =>
      a.locator(`[data-slot='docblocks/database-cell'][data-column-id='${atColId}'][data-row='${index}']`);

    // The canonical's shapes stand the local label (the midnight's zero's
    // stand is the date only; the seconds stand over the non-zero's —
    // the short time carries no seconds).
    await expect(cell(0)).toBeVisible(SETTLE);
    await expect(cell(0)).toHaveText(localLabelOf("2026-03-10"), SETTLE);
    await expect(cell(1)).toHaveText(localLabelOf("2026-03-10T18:00"));
    await expect(cell(2)).toHaveText(localLabelOf("2026-03-10T18:00:05"));

    // The wire's instants stand the local-calendar's label (the offset's
    // apply over the instant — the engine's `Date`'s parse's stand): the
    // expected over the same parse (the time-zone's stand).
    await expect(cell(3)).toHaveText(localLabelOf("2026-03-10T18:00:00Z"));
    await expect(cell(4)).toHaveText(localLabelOf("2026-03-10T15:00:00-03:00"));
    await expect(cell(5)).toHaveText(localLabelOf("2026-03-10T18:00:00.250Z"));

    // The invalid's text stands the empty's display (the parse's null's
    // stand — the label's absent, the wire's value intact; the raw's text's
    // `data-empty`'s stand is the absent's value's, not the parse's).
    expect(await cell(6).getAttribute("data-empty")).toBe(null);
    await expect(cell(6)).toHaveText("");
    expect(await wireValue(a, tableId, atColId, 0)).toBe("2026-03-10");

    // The paste's validation: the locale's form is skipped (the no-write's
    // stand), the ISO's instant normalizes to the canonical's instant form
    // over the write (the shape gate's parity over the filter's).
    const target = cell(0);
    await target.click();
    await pastePlainText(target, "10.03.2026 18:00");
    await expect.poll(async () => (await wireValue(a, tableId, atColId, 0)) === "2026-03-10", SETTLE).toBe(true);

    await pastePlainText(target, "2026-04-01T14:30:00Z");
    await expect
      .poll(async () => await wireValue(a, tableId, atColId, 0), SETTLE)
      .toBe(utcInstantOf("2026-04-01T14:30:00Z"));
    await expect(target).toHaveText(localLabelOf("2026-04-01T14:30:00Z"), SETTLE);
  } finally {
    await context.close();
  }
});
