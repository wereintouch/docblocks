// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Block, TableBlock } from "docblocks-core";

import { autoTableWidths, headerColumnTexts } from "../src/blocks/table";
import { renderTableDoc, seam } from "./table-context.helpers";

describe("the table's auto-widths computation", () => {
  it("floors a base at the minimum width (the stretch's stand over the floor — the no-stretch's sum)", () => {
    // The floor stands on the base: the no-stretch's sum (sum == container)
    // stands the floored bases.
    expect(autoTableWidths([0, 40], 100)).toEqual([50, 50]);
    // The sum at the container stands the bases (no stretch).
    expect(autoTableWidths([300, 300], 600)).toEqual([300, 300]);
    // The sum over the container stands un-stretched (the overflow scrolls).
    expect(autoTableWidths([500, 500], 900)).toEqual([500, 500]);
    // The unmeasured container (the zero's stand) stands the bases.
    expect(autoTableWidths([200, 200], 0)).toEqual([200, 200]);
  });

  it("stretches the sum to the container proportionally (the last column absorbs the drift)", () => {
    const widths = autoTableWidths([100, 200, 100], 900);
    expect(widths).toHaveLength(3);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBe(900);
    // The proportion stands (the 200's base stands twice the 100's, the
    // rounding drift over the first columns absorbed by the last).
    expect(widths[1]!).toBeGreaterThanOrEqual(2 * widths[0]! - 1);
    expect(widths[1]!).toBeLessThanOrEqual(2 * widths[0]! + 2);
  });

  it("keeps every stretched column at or over the minimum floor", () => {
    const widths = autoTableWidths([0, 0, 0], 901);
    for (const width of widths) expect(width).toBeGreaterThanOrEqual(50);
  });
});

describe("the table's header column texts (the auto-sizing's basis)", () => {
  it("reads the cell's own text over its column's binding (not the row's position)", () => {
    const table: TableBlock = {
      type: "table",
      columnOrder: ["c0", "c1", "c2"],
      children: ["row"],
    };
    const blocks: Record<string, Block> = {
      table: {
        type: "table",
        columnOrder: ["c0", "c1", "c2"],
        children: ["row"],
      },
      row: { type: "table-row", children: ["cell1", "cell0"] },
      // The short-row residue: the cells' order diverges from the columns' —
      // the binding stands the placement.
      cell1: { type: "table-cell", attrs: { columnId: "c1" }, children: ["para1"] },
      cell0: { type: "table-cell", attrs: { columnId: "c0" }, children: [] },
      para1: { type: "paragraph", content: [{ text: "Status", marks: {} }] },
    };
    expect(headerColumnTexts(blocks, table)).toEqual(["", "Status", ""]);
  });

  it("reads the cell's own runs over the text children (the non-text children stand nothing)", () => {
    const table: TableBlock = { type: "table", columnOrder: ["c0"], children: ["row"] };
    const blocks: Record<string, Block> = {
      row: { type: "table-row", children: ["cell"] },
      cell: {
        type: "table-cell",
        attrs: { columnId: "c0" },
        content: [{ text: "Name", marks: {} }],
        children: ["para", "image"],
      },
      para: { type: "paragraph", content: [{ text: "subtitle", marks: {} }] },
      image: { type: "image", attrs: { src: "f1" } },
    };
    expect(headerColumnTexts(blocks, table)).toEqual(["Name\nsubtitle"]);
  });

  it("a merged header's text stands its anchor column (the covered columns the empty stand)", () => {
    const table: TableBlock = { type: "table", columnOrder: ["c0", "c1", "c2"], children: ["row"] };
    const blocks: Record<string, Block> = {
      row: { type: "table-row", children: ["anchor", "cell2"] },
      // The anchor covers c0 + c1 (c1's cell is absent from the row).
      anchor: {
        type: "table-cell",
        attrs: { columnId: "c0", colspan: 2 },
        children: ["para"],
      },
      cell2: { type: "table-cell", attrs: { columnId: "c2" }, children: [] },
      para: { type: "paragraph", content: [{ text: "Spanned", marks: {} }] },
    };
    expect(headerColumnTexts(blocks, table)).toEqual(["Spanned", "", ""]);
  });

  it("a table without a first row stands the empty texts (the count's stand)", () => {
    const table: TableBlock = { type: "table", columnOrder: ["c0", "c1"], children: [] };
    expect(headerColumnTexts({}, table)).toEqual(["", ""]);
  });
});

describe("the seam's release materializes the widthless table's layout", () => {
  it("a seam drag over a widthless table stands the full widths' commit (one undo step back to the auto stand)", () => {
    const { doc, tableId } = renderTableDoc();
    // The widthless stand: no stored widths (the read stands no attr).
    const before = doc.getBlock(tableId);
    expect(before !== null && before.type === "table" && before.attrs?.columnWidths).toBeUndefined();

    fireEvent.pointerDown(seam(0), { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(seam(0), { clientX: 140, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(seam(0), { clientX: 140, clientY: 50, pointerId: 1 });

    const after = doc.getBlock(tableId);
    // The jsdom's unmeasured stand: the auto's stand stands the defaults,
    // so the unchanged columns' equal-value commit stands the no-op — the
    // stored's stand lands the changed column only (the browser's stand —
    // the stretched widths — materializes the full layout; the e2e's pin).
    expect(after !== null && after.type === "table" && after.attrs?.columnWidths).toEqual([140, 100]);

    doc.undo();
    const undone = doc.getBlock(tableId);
    expect(undone !== null && undone.type === "table" && undone.attrs?.columnWidths).toBeUndefined();
  });

  it("a seam drag over a width-set table writes only the changed column (the stand's parity)", () => {
    const { doc, tableId } = renderTableDoc([100, 150]);
    fireEvent.pointerDown(seam(0), { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(seam(0), { clientX: 120, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(seam(0), { clientX: 120, clientY: 50, pointerId: 1 });

    const after = doc.getBlock(tableId);
    expect(after !== null && after.type === "table" && after.attrs?.columnWidths).toEqual([120, 150]);
    doc.undo();
    const undone = doc.getBlock(tableId);
    expect(undone !== null && undone.type === "table" && undone.attrs?.columnWidths).toEqual([100, 150]);
  });
});
