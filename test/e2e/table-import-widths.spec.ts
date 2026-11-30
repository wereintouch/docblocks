// The widthless table's auto-sizing: a GFM markdown paste (the import's
// stand) and a widthless doc table stand the columns over the header text
// (one line, the minimum floor) stretched to the page column's content
// width (the table spans the content — no narrow-default stand). The
// explicit columnWidths keep the priority (un-stretched), a sum over the
// container scrolls (un-stretched), and the first seam gesture materializes
// the full layout (the stored widths stand the full array; the undo reverts
// to the auto stand).
import { type Page, expect, test } from "@playwright/test";

import {
  SETTLE,
  editorContext,
  grantClipboardPermissions,
  openPane,
  pasteFromClipboard,
  seedClipboardPayload,
} from "./helpers";

interface TableGeom {
  /** The frame's (the content column's) width + the right edge (the scroll's root box). */
  root: number;
  rootRight: number;
  /** The table's rendered width + the right edge. */
  table: number;
  tableRight: number;
  cols: number[];
  widths?: number[];
}

/** The pane's first table (the geometry from the DOM + the doc's stored widths). */
async function tableGeom(page: Page, client: "a" | "b"): Promise<TableGeom | null> {
  return page.evaluate((c: "a" | "b") => {
    const scope = document.querySelector(`[data-testid="doc-${c}"]`);
    const root = scope?.querySelector<HTMLElement>('[data-slot="docblocks/table-scroll"]');
    const table = scope?.querySelector<HTMLTableElement>('table[data-slot="docblocks/table"]');
    const colEls = scope?.querySelectorAll<HTMLElement>("colgroup > col") ?? [];
    if (root === null || root === undefined || table === null || table === undefined) return null;
    const doc = window.__paneDocs?.[c];
    let tableId: string | null = null;
    if (doc !== undefined && doc !== null) {
      for (const [id, block] of Object.entries(doc.toJSON().blocks)) {
        if (block.type === "table") {
          tableId = id;
          break;
        }
      }
    }
    const block = tableId === null || doc === undefined || doc === null ? null : doc.getBlock(tableId);
    const rootBox = root.getBoundingClientRect();
    const tableBox = table.getBoundingClientRect();
    return {
      root: root.clientWidth,
      rootRight: rootBox.right,
      table: table.offsetWidth,
      tableRight: tableBox.right,
      cols: Array.from(colEls).map((el) => Number.parseFloat(el.style.width) || 0),
      widths:
        block !== null && block.type === "table" ? (block.attrs?.columnWidths as number[] | undefined) : undefined,
    };
  }, client);
}

/** Seeds a widthless (or explicit-widths) table with the given header row. */
async function seedWidthlessTable(page: Page, client: "a" | "b", headers: string[], widths?: number[]): Promise<void> {
  await page.evaluate(
    ({ c, headers, widths }) => {
      const doc = window.__paneDocs?.[c];
      if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
      doc.transact(() => {
        const tableId = doc.insertBlock("table", {
          cols: headers.length,
          ...(widths !== undefined ? { columnWidths: widths } : {}),
        });
        for (const rowKind of ["header", "body"] as const) {
          const rowId = doc.insertBlock("table-row", undefined, { parent: tableId });
          for (let col = 0; col < headers.length; col += 1) {
            const cellId = doc.insertBlock("table-cell", undefined, { parent: rowId });
            const paragraphId = doc.insertBlock("paragraph", undefined, { parent: cellId });
            doc.insertText(paragraphId, 0, rowKind === "header" ? headers[col]! : `value ${col}`);
          }
        }
      });
    },
    { c: client, headers, widths }
  );
}

/** The pointer drag from `from` by the given delta (the stepped move stands the session's pointer-moves). */
async function dragBy(page: Page, from: { x: number; y: number }, dx: number): Promise<void> {
  const steps = 8;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + (dx * step) / steps, from.y);
  }
  await page.mouse.up();
}

/** The full-width stand: the table's right edge stands the content's right
 * edge (the handle's band stands over the content's left part — the table's
 * width spans the content over the band). */
const spansContent = (g: TableGeom): boolean => Math.abs(g.tableRight - g.rootRight) <= 1;

test("a GFM-pasted widthless table spans the page column's content width (the header's proportion)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  await grantClipboardPermissions(context);
  const a = await context.newPage();
  await openPane(a, "a", `tbl-import-widths-${Math.random().toString(36).slice(2, 8)}`);
  try {
    const md = [
      "| A very long header name for the first column | B | Some medium |",
      "| --- | --- | --- |",
      "| x1 | x2 | x3 |",
    ].join("\n");
    await seedClipboardPayload(a, { plain: md });
    await a.locator('[data-testid="doc-a"] [data-slot="docblocks/block-content"]').first().click();
    await pasteFromClipboard(a);

    // The auto stand: the table spans the content (the root's width), the
    // doc carries no stored widths, and the long header's column stands
    // wider than the short one's.
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      expect(g!.widths).toBeUndefined();
      expect(spansContent(g!)).toBe(true);
      expect(g!.cols).toHaveLength(3);
      expect(g!.cols[0]!).toBeGreaterThan(g!.cols[1]! * 2);
      expect(g!.cols[2]!).toBeGreaterThan(g!.cols[1]!);
    }).toPass(SETTLE);
  } finally {
    await context.close();
  }
});

test("the seam's release over an auto-sized table materializes the full layout (the undo reverts)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  await openPane(a, "a", `tbl-import-seam-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await seedWidthlessTable(a, "a", ["The first column header", "C", "Another header"]);

    // The auto stand's total (the content's width).
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      expect(g!.widths).toBeUndefined();
      expect(spansContent(g!)).toBe(true);
    }).toPass(SETTLE);

    const before = await tableGeom(a, "a");
    if (before === null) throw new Error("the table should stand");

    // The seam's drag (+40 px over column 0): the release commits the full
    // layout — the stored widths stand the full array, and the total stands
    // the auto's total over the drag (the seam widens the table — the
    // overflow's stand, like every explicit-widths table).
    const seam = a.locator('[data-testid="doc-a"] [data-slot="docblocks/table-col-resize"][data-index="0"]');
    const box = await seam.boundingBox();
    if (box === null) throw new Error("the seam has no box");
    await dragBy(a, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 40);
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      expect(g!.widths).toHaveLength(3);
      expect(Math.abs(g!.tableRight - (before!.tableRight + 40))).toBeLessThanOrEqual(2);
    }).toPass(SETTLE);

    // The undo reverts to the auto stand (no stored widths, the total stands).
    await a.evaluate(() => {
      const doc = window.__paneDocs?.a;
      if (doc === null || doc === undefined) throw new Error("the pane's doc is not mounted");
      doc.undo();
    });
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      expect(g!.widths).toBeUndefined();
      expect(spansContent(g!)).toBe(true);
    }).toPass(SETTLE);
  } finally {
    await context.close();
  }
});

test("the explicit columnWidths stand un-stretched (the priority over the auto stand)", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  await openPane(a, "a", `tbl-import-explicit-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await seedWidthlessTable(a, "a", ["The first column header", "Another header"], [120, 140]);
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      expect(g!.widths).toEqual([120, 140]);
      // Un-stretched: the table stands the stored sum (not the content's
      // width; the 1 px tolerance stands the collapsed borders' stand).
      expect(Math.abs(g!.table - 260)).toBeLessThanOrEqual(1);
      expect(g!.root).toBeGreaterThan(260);
    }).toPass(SETTLE);
  } finally {
    await context.close();
  }
});

test("a widthless table over the container's width stands un-stretched (the overflow scrolls)", async ({ browser }) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  await openPane(a, "a", `tbl-import-overflow-${Math.random().toString(36).slice(2, 8)}`);
  try {
    const long = "a".repeat(300);
    await seedWidthlessTable(a, "a", [long, long]);
    await expect(async () => {
      const g = await tableGeom(a, "a");
      expect(g).not.toBeNull();
      // The bases' sum stands over the container: no stretch, the scroll's
      // stand.
      expect(g!.table).toBeGreaterThan(g!.root);
    }).toPass(SETTLE);
  } finally {
    await context.close();
  }
});
