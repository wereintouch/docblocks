// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";
import type { DatabaseBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlockRendererMap } from "../src/blocks/renderers";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// the grid's cells spec — part 4 of 5.

// The radix Select drives the cell's pick through the pointer-capture API
// (setPointerCapture / hasPointerCapture), which jsdom does not implement.
// The stub keeps the open/pick gesture testable in the unit suite.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

const CREATED_AT = "2026-10-10T00:00:00.000Z";

type TestDoc = ReturnType<typeof createDoc>;

/** The write context (a fresh operation id per call). */
function ctx(): MutationContext {
  return newMutationContext();
}

/** Seeds the doc (prepare returns the database id), then renders provider + editor. */
function renderDoc(
  prepare: (doc: TestDoc) => string,
  renderers?: BlockRendererMap,
  bridge?: DatabaseBridge
): { doc: TestDoc; db: string } {
  const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
  const db = prepare(doc);
  render(
    <EditorProvider doc={doc} blockRenderers={renderers} databaseBridge={bridge ?? getDefaultBridge()}>
      <Editor />
    </EditorProvider>
  );
  return { doc, db };
}

// A module-shared default bridge so the inline-form tests (which pass no
// bridge) share one instance; the external-form tests seed their own table
// on a fresh bridge to keep the assertions deterministic.
let defaultBridge: DatabaseBridge | null = null;
function getDefaultBridge(): DatabaseBridge {
  defaultBridge ??= createMemoryDatabaseBridge();
  return defaultBridge;
}

/** Waits for the grid's async load to settle (the ready / broken phase). */
async function settleGrid() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The grid's seeded ids: the table, the enum's options table, the
 *  bridge-assigned column ids, and the option's row ids (the enum's cell
 *  value is the option's row id, the display stands the name's label). */
interface SeededGrid {
  bridge: ReturnType<typeof createMemoryDatabaseBridge>;
  tableId: string;
  statusesId: string;
  cols: { title: string; n: string; done: string; status: string };
  optionCols: { name: string; color: string };
  options: { todo: string; active: string; done: string };
}

/** Seeds the grid's tables over the bridge (the Demo table + the Statuses'
 *  option rows), returning the generated ids. */
async function seedGrid(bridge: ReturnType<typeof createMemoryDatabaseBridge>): Promise<SeededGrid> {
  const table = await bridge.createTable({ name: "Demo" }, ctx());
  const tableId = table.result.id;
  // The options' table (the option IS a row — the `name` / the `color`
  // columns stand the labels / the chip's colors over the cell's keys).
  const statuses = await bridge.createTable({ name: "Statuses" }, ctx());
  const statusesId = statuses.result.id;
  const optionName = await bridge.createColumn(
    statusesId,
    { column: { name: "name", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const optionColor = await bridge.createColumn(
    statusesId,
    { column: { name: "color", type: "text", position: 1, nullable: true } },
    ctx()
  );
  const option = async (label: string): Promise<string> =>
    (
      await bridge.batchRows(
        statusesId,
        { ops: [{ op: "create", row: { [optionName.result.id]: label }, beforeRowId: null }] },
        ctx()
      )
    ).result.rows[0]!.id;
  const options = { todo: await option("todo"), active: await option("active"), done: await option("done") };
  const title = await bridge.createColumn(
    tableId,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const n = await bridge.createColumn(
    tableId,
    { column: { name: "N", type: "integer", position: 1, nullable: true } },
    ctx()
  );
  const done = await bridge.createColumn(
    tableId,
    { column: { name: "Done", type: "boolean", position: 2, nullable: true } },
    ctx()
  );
  const status = await bridge.createColumn(
    tableId,
    {
      column: {
        name: "Status",
        type: "text",
        position: 3,
        nullable: true,
        reference: { kind: "enum", tableId: statusesId, many: false },
      },
    },
    ctx()
  );
  await bridge.batchRows(
    tableId,
    {
      ops: [
        {
          op: "create",
          row: {
            [title.result.id]: "a",
            [n.result.id]: 1,
            [done.result.id]: false,
            [status.result.id]: options.todo,
          },
          beforeRowId: null,
        },
        {
          op: "create",
          row: {
            [title.result.id]: "b",
            [n.result.id]: 2,
            [done.result.id]: true,
            [status.result.id]: options.active,
          },
          beforeRowId: null,
        },
      ],
    },
    ctx()
  );
  return {
    bridge,
    tableId,
    statusesId,
    cols: { title: title.result.id, n: n.result.id, done: done.result.id, status: status.result.id },
    optionCols: { name: optionName.result.id, color: optionColor.result.id },
    options,
  };
}

/** The grid on a fresh bridge (title / n / done / status; two rows). */
async function renderGrid(attrs: Record<string, unknown> = {}) {
  const bridge = createMemoryDatabaseBridge();
  const seeded = await seedGrid(bridge);
  const { doc, db } = renderDoc(
    (d) => d.insertBlock("database", { tableId: seeded.tableId, ...attrs }),
    undefined,
    bridge
  );
  await settleGrid();
  return { doc, db, ...seeded };
}

afterEach(() => cleanup());

describe("the grid's cells (the type editors)", () => {
  it("the grid's horizontal scroller stands the ScrollArea (the thin-scrollbar contract)", async () => {
    await renderGrid();
    const grid = document.querySelector<HTMLElement>("[data-slot='docblocks/database-grid']");
    expect(grid).not.toBeNull();
    // The scroll container is the ScrollArea primitive (the thin native
    // scrollbar styled to the theme's border color), not a bare overflow div.
    expect(grid!.className).toContain("scrollbar-thin");
    expect(grid!.className).toContain("scrollbar-color:var(--border)_transparent");
    expect(grid!.className).toContain("overflow-auto");
  });
  it("the columns stand the fixed default track (the content width = the sum — never the container's stretch)", async () => {
    const { db } = await renderGrid();
    const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
    const columns = (document.querySelectorAll("[data-slot='docblocks/database-header-cell']") ?? []).length;
    // The fixed default track per visible column + the trailing row-menu
    // rail (2.5rem).
    expect(table.style.gridTemplateColumns).toBe(`${Array(columns).fill("160px").join(" ")} 2.5rem`);
    // The grid's content width is the tracks' sum: it never stretches to
    // the container (a wider table stands the ScrollArea's horizontal
    // scroll instead).
    expect(table.className).toContain("w-max");
    expect(table.className).not.toContain("w-full");
    // The trailing rails (the rows' menu / the header's add-column) stand
    // pinned to the scroller's right edge.
    const rowMenu = document.querySelector<HTMLElement>("[data-slot='docblocks/database-row-menu']")!;
    expect(rowMenu.className).toContain("sticky");
    expect(rowMenu.className).toContain("right-0");
    const addColumn = document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column']")!;
    expect(addColumn.className).toContain("sticky");
    expect(addColumn.className).toContain("right-0");
    // The committed widths win over the default track.
    void db;
  });
  it("the committed widths stand the tracks (the default applies only without them)", async () => {
    await renderGrid({ columnWidths: [200, 90] });
    const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
    // The first two tracks stand the committed widths; the rest stand the
    // fixed default.
    expect(table.style.gridTemplateColumns).toBe("200px 90px 160px 160px 2.5rem");
  });
  it("the header's right-edge seam resizes the column (the columnWidths attr; the no-op drag stands none)", async () => {
    const { doc, db } = await renderGrid();
    const dbAttrs = () => (doc.getBlock(db) as DatabaseBlock | null)?.attrs ?? {};
    const seam = () =>
      document.querySelector<HTMLElement>("[data-slot='docblocks/database-col-resize'][data-index='0']");
    expect(seam()).not.toBeNull();

    // The drag past the threshold: the live preview is view state (the doc
    // stands until the release), the release commits the widths (one
    // updateBlock). The jsdom rects stand zero: the start width is the
    // fixed default track (160), the delta stands the new width, the
    // untouched columns stand the default. The preview locks every column
    // over its rendered width (no flexible track over the session).
    fireEvent.pointerDown(seam()!, { clientX: 100, clientY: 5 });
    fireEvent.pointerMove(seam()!, { clientX: 160, clientY: 5 });
    expect(dbAttrs().columnWidths).toBeUndefined();
    const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']");
    expect(table!.style.gridTemplateColumns).toContain("220px");
    expect(table!.style.gridTemplateColumns).toBe("220px 160px 160px 160px 2.5rem");
    fireEvent.pointerUp(seam()!, { clientX: 160, clientY: 5 });
    await settleGrid();
    expect(dbAttrs().columnWidths).toEqual([220, 160, 160, 160]);
    expect(table!.style.gridTemplateColumns).toContain("220px");

    // A 0 px drag stands a no-op (the attr stands no write).
    fireEvent.pointerDown(document.querySelector("[data-slot='docblocks/database-col-resize'][data-index='1']")!, {
      clientX: 200,
      clientY: 5,
    });
    fireEvent.pointerMove(document.querySelector("[data-slot='docblocks/database-col-resize'][data-index='1']")!, {
      clientX: 200,
      clientY: 5,
    });
    fireEvent.pointerUp(document.querySelector("[data-slot='docblocks/database-col-resize'][data-index='1']")!, {
      clientX: 200,
      clientY: 5,
    });
    await settleGrid();
    expect(dbAttrs().columnWidths).toEqual([220, 160, 160, 160]);
  });
});
