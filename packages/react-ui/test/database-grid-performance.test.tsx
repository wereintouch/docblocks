// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createElement } from "react";

import { DatabaseTable } from "../src";
import { AddColumnCell } from "../src/database/grid/AddColumnCell";
import { HeaderResizeHandle } from "../src/database/grid/HeaderResizeHandle";
import { RowMenuCell } from "../src/database/grid/cells/RowMenuCell";
import { newMutationContext } from "../src/database/use-database-table";

const cellRenders = vi.hoisted(() => ({ count: 0, ids: [] as string[], headers: 0, menus: 0 }));
vi.mock("../src/database/grid/HeaderCell", async (importOriginal) => {
  const { HeaderCell } = await importOriginal<typeof import("../src/database/grid/HeaderCell")>();
  return {
    HeaderCell: (props: Parameters<typeof HeaderCell>[0]) => {
      cellRenders.headers++;
      return createElement(HeaderCell, props);
    },
  };
});
vi.mock("../src/database/grid/cells/RowMenuCell", async (importOriginal) => {
  const { RowMenuCell } = await importOriginal<typeof import("../src/database/grid/cells/RowMenuCell")>();
  return {
    RowMenuCell: (props: Parameters<typeof RowMenuCell>[0]) => {
      cellRenders.menus++;
      return createElement(RowMenuCell, props);
    },
  };
});
vi.mock("../src/database/grid/cells/DatabaseCellContent", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/database/grid/cells/DatabaseCellContent")>();
  return {
    ...original,
    DatabaseCellContent: (props: Parameters<typeof original.DatabaseCellContent>[0]) => {
      cellRenders.count += 1;
      cellRenders.ids.push(`${props.rowId}/${props.column.name}`);
      return createElement(original.DatabaseCellContent, props);
    },
  };
});

afterEach(cleanup);

describe("cell render isolation", () => {
  it.each([40, 100])("isolates selection and checkbox updates across a projected refresh (%i rows)", async (count) => {
    const base = withFormulaProjection(createMemoryDatabaseBridge(), true);
    const tableId = (await base.createTable({ name: "Tasks" }, newMutationContext())).result.id;
    for (const [position, name] of ["Title", "Done", "Notes"].entries()) {
      await base.createColumn(
        tableId,
        { column: { name, position, type: name === "Done" ? "boolean" : "text", nullable: true } },
        newMutationContext()
      );
    }
    const { columns } = await base.describeTable(tableId);
    const { result } = await base.batchRows(
      tableId,
      {
        ops: Array.from({ length: count }, (_, i) => ({
          op: "create" as const,
          row: { [columns[0]!.id]: `Row ${i}`, [columns[1]!.id]: false },
          beforeRowId: null,
        })),
      },
      newMutationContext()
    );
    const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
    const bridge = await base.openProjection!(projection);
    const snapshots = vi.spyOn(bridge, "snapshotTable");
    const { container } = render(
      <DatabaseTable
        bridge={bridge}
        projection={projection}
        tableId={tableId}
        grants={{ read: true, editData: true, managePersonalViews: true, saveCommonView: true }}
      />
    );
    const cells = () => container.querySelectorAll<HTMLElement>('[data-slot="docblocks/database-cell"]');
    await waitFor(() => expect(cells().length).toBeGreaterThan(4));
    if (count === 40) expect(cells()).toHaveLength(120);
    else expect(cells().length).toBeLessThan(3 * count);
    const first = cells()[0]!;
    const second = cells()[4]!;
    const checkbox = second.querySelector('[data-slot="docblocks/database-cell-checkbox-wrap"]')!;
    const firstKey = `${result.rows[0]!.id}/Title`;
    const secondKey = `${result.rows[1]!.id}/Done`;
    const press = (cell: Element) => {
      fireEvent.pointerDown(cell, { button: 0 });
      fireEvent.pointerUp(cell);
    };
    const renders = () => cellRenders.ids.splice(0);
    renders();
    const { headers, menus } = cellRenders;
    expect(headers).toBeGreaterThan(0);
    expect(menus).toBeGreaterThan(0);
    press(first);
    const select = renders();
    press(second);
    const move = renders();
    press(checkbox);
    const repeat = renders();
    snapshots.mockClear();
    await act(async () => {
      fireEvent.click(checkbox, { detail: 1 });
    });
    await waitFor(() => expect(second.querySelector("[role=checkbox]")?.getAttribute("aria-checked")).toBe("true"));
    expect(snapshots).toHaveBeenCalled();
    const toggle = renders();
    expect([select.length, move.length, repeat.length, toggle.length]).toEqual([1, 2, 0, 1]);
    expect(select).toEqual([firstKey]);
    expect(move).toEqual([firstKey, secondKey]);
    expect(toggle).toEqual([secondKey]);
    expect(cellRenders.menus).toBe(menus);
    expect(cellRenders.headers).toBe(headers);
  });
});

describe("grid preview", () => {
  it("updates resize and drag previews without rendering data cells on pointer moves", async () => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    const bridge = createMemoryDatabaseBridge();
    const tableId = (await bridge.createTable({ name: "Tasks" }, newMutationContext())).result.id;
    const column = (
      await bridge.createColumn(
        tableId,
        {
          column: { name: "Title", type: "text", position: 0, nullable: true },
        },
        newMutationContext()
      )
    ).result.id;
    const other = (
      await bridge.createColumn(
        tableId,
        {
          column: { name: "Other", type: "text", position: 1, nullable: true },
        },
        newMutationContext()
      )
    ).result.id;
    await bridge.batchRows(
      tableId,
      {
        ops: [{ op: "create", row: { [column]: "Hello" }, beforeRowId: null }],
      },
      newMutationContext()
    );
    const onViewChange = vi.fn();
    const { container } = render(
      <DatabaseTable
        bridge={bridge}
        tableId={tableId}
        view={{ frozenColumns: [column, other] }}
        onViewChange={onViewChange}
      />
    );
    await waitFor(() => expect(container.querySelector('[data-slot="docblocks/database-cell"]')).not.toBeNull());
    const table = container.querySelector<HTMLElement>('[data-slot="docblocks/database-table"]')!;
    const header = container.querySelector<HTMLElement>(
      `[data-column-id="${column}"][data-slot="docblocks/database-header-cell"]`
    )!;
    const seam = header.querySelector<HTMLElement>('[data-slot="docblocks/database-col-resize"]')!;
    expect(seam).not.toBeNull();
    fireEvent.pointerDown(seam, { button: 0, clientX: 100 });
    const resizeRenders = cellRenders.count;
    fireEvent.pointerMove(seam, { clientX: 120 });
    fireEvent.pointerMove(seam, { clientX: 140 });
    expect(cellRenders.count).toBe(resizeRenders);
    expect(table.style.gridTemplateColumns).toContain("200px");
    expect(table.style.getPropertyValue("--grid-left-1")).toBe("200px");
    expect(onViewChange).not.toHaveBeenCalled();
    fireEvent.pointerCancel(seam);
    expect(table.style.getPropertyValue("--grid-left-1")).toBe("160px");
    fireEvent.pointerDown(header, { button: 0, clientX: 100 });
    fireEvent.pointerMove(header, { clientX: 120 });
    const dragRenders = cellRenders.count;
    fireEvent.pointerMove(header, { clientX: 140 });
    expect(cellRenders.count).toBe(dragRenders);
    expect(table.style.getPropertyValue("--grid-transform-0")).toBe("translateX(40px)");
    expect(onViewChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(header, { clientX: 140 });
  });
});

describe("grid header", () => {
  it("keeps the corner and height resize overlay sticky", () => {
    const { container } = render(
      <>
        <AddColumnCell gridColumn={2} readOnly form={null as never} systemRoles={[]} OptionsEditor={() => null} />
        <HeaderResizeHandle
          resizing={false}
          onPointerDown={vi.fn()}
          onPointerMove={vi.fn()}
          onPointerUp={vi.fn()}
          onPointerCancel={vi.fn()}
        />
      </>
    );
    expect(container.querySelector('[data-slot="docblocks/database-add-column"]')?.className).toContain("top-0");
    expect(screen.getByRole("separator").parentElement?.className).toContain("sticky top-0");
  });
});

describe("grid row menu", () => {
  it("hides move actions while sorted and restores them when unsorted", () => {
    const props = {
      rowId: "row",
      rowMenu: "row",
      setRowMenu: vi.fn(),
      canMoveUp: true,
      canMoveDown: true,
      onMoveUp: vi.fn(),
      onMoveDown: vi.fn(),
      onRemove: vi.fn(),
      lastRow: false,
      filterPending: false,
    };
    const { rerender } = render(<RowMenuCell {...props} sorted />);
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    rerender(<RowMenuCell {...props} sorted={false} />);
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("menuitem")[0]!);
    expect(props.onMoveUp).toHaveBeenCalledOnce();
  });
});
