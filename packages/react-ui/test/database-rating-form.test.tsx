// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { BridgeColumn, DatabaseBridge } from "../src/database/bridge";
import { BridgeError } from "../src/database/bridge";
import { AddColumnControl } from "../src/database/grid/AddColumnControl";
import { GridHeaderCell } from "../src/database/grid/GridHeaderCell";
import { useColumnForm } from "../src/database/grid/use-column-form";
import { useGridActions } from "../src/database/grid/use-grid-actions";
import { useGridHeaderActions } from "../src/database/grid/use-grid-header-actions";
import type { useDatabaseTable } from "../src/database/use-database-table";
import { DocblocksI18nProvider } from "../src/i18n";

afterEach(cleanup);

const RATING_COLUMN: BridgeColumn = {
  id: "score",
  name: "Score",
  type: "rating",
  rating: { style: "flag", color: "#15803d", max: 8 },
};

const noop = () => undefined;
const noOptions = () => null;

function setup(column = RATING_COLUMN, locale = "en") {
  const bridge = { listTables: vi.fn(async () => []) } as unknown as DatabaseBridge;
  const addColumn = vi.fn<ReturnType<typeof useDatabaseTable>["addColumn"]>().mockResolvedValue("created");
  const updateColumn = vi.fn(async () => undefined);
  const renameColumn = vi.fn(async () => undefined);
  function GridControls({ currentColumn }: { currentColumn: BridgeColumn }) {
    const data = {
      phase: "ready",
      table: { name: "Reviews", columns: [currentColumn] },
      capabilities: [],
      addColumn,
      updateColumn,
      renameColumn,
    } as unknown as ReturnType<typeof useDatabaseTable>;
    const form = useColumnForm({
      bridge,
      tableId: "table",
      data,
      refTableData: {},
      readColumnOrder: noop,
      onViewChange: noop,
    });
    const header = useGridHeaderActions({
      columns: [currentColumn],
      readOnly: false,
      data,
      form,
      updateView: noop,
      onColumnPointerDown: noop,
      onColumnPointerUp: noop,
      onSeamPointerDown: () => noop,
      onDeleteColumn: noop,
    });
    const actions = useGridActions({
      ...header,
      onColumnPointerMove: noop,
      onSeamPointerMove: noop,
      onSeamPointerUp: noop,
      onSeamPointerCancel: noop,
    });
    return (
      <>
        <GridHeaderCell
          actions={actions}
          column={currentColumn}
          colIndex={0}
          canConvert={false}
          canReset={false}
          resizing={false}
          dragDx={0}
          dragShifted={false}
          menuOpen={header.columnMenu === currentColumn.id}
          hidden={false}
        />
        <AddColumnControl form={form} systemRoles={[]} OptionsEditor={noOptions} />
      </>
    );
  }

  const controls = (currentColumn: BridgeColumn) => (
    <DocblocksI18nProvider locale={locale}>
      <GridControls currentColumn={currentColumn} />
    </DocblocksI18nProvider>
  );
  const { rerender } = render(controls(column));
  return { addColumn, updateColumn, renameColumn, showPeerColumn: (peer: BridgeColumn) => rerender(controls(peer)) };
}

async function openCreate(label: string, trigger = "Add column") {
  fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));
  return within(await screen.findByRole("dialog"));
}

async function openEdit() {
  const header = document.querySelector<HTMLElement>('[data-slot="docblocks/database-column-menu"]')!;
  fireEvent.keyDown(header, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit rating settings" }));
  return within(await screen.findByRole("dialog"));
}

it.each([
  ["User", "user"],
  ["URL", "url"],
  ["Email", "email"],
  ["Phone", "phone"],
])("creates a %s column from the add-column menu", async (label, type) => {
  const { addColumn } = setup();
  const form = await openCreate(label);
  expect(form.getByLabelText("Name")).toHaveProperty("value", label);
  fireEvent.click(form.getByRole("button", { name: "Add column" }));
  expect(addColumn).toHaveBeenCalledWith(expect.objectContaining({ type, name: label }), undefined);
  expect(addColumn.mock.calls[0]?.[0]).not.toHaveProperty("rating");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("creates a rating with the default style, color, and maximum", async () => {
  const { addColumn } = setup();
  const form = await openCreate("Rating");
  expect(form.getByRole("button", { name: "Star", pressed: true }).querySelector("svg")).not.toBeNull();
  expect(form.getByLabelText("Rating color")).toHaveProperty("value", "#eab308");
  expect(form.getByRole("spinbutton", { name: "Maximum rating" })).toHaveProperty("value", "5");
  fireEvent.click(form.getByRole("button", { name: "Add column" }));
  expect(addColumn).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "rating",
      rating: { style: "star", color: "#eab308", max: 5 },
    }),
    undefined
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps the rating draft open when create fails", async () => {
  const { addColumn } = setup();
  addColumn.mockRejectedValueOnce(new BridgeError("validation", "Cannot create this rating."));
  const form = await openCreate("Rating");
  fireEvent.click(form.getByRole("button", { name: "Thumbs up" }));
  fireEvent.click(form.getByRole("button", { name: "Add column" }));
  expect((await form.findByRole("alert")).textContent).toBe("Cannot create this rating.");
  expect(form.getByRole("button", { name: "Thumbs up", pressed: true })).not.toBeNull();
});

it("rejects invalid maximums before creating and sends the selected settings", async () => {
  const { addColumn } = setup();
  const form = await openCreate("Rating");
  const max = form.getByRole("spinbutton", { name: "Maximum rating" });
  const save = form.getByRole("button", { name: "Add column" });
  for (const value of ["", "0", "1.5", "101"]) {
    fireEvent.change(max, { target: { value } });
    fireEvent.click(save);
    expect(form.getByRole("alert").textContent).toContain("whole number from 1 to 100");
    expect(addColumn).not.toHaveBeenCalled();
  }
  fireEvent.click(form.getByRole("button", { name: "Heart" }));
  fireEvent.change(form.getByLabelText("Rating color"), { target: { value: "#ff0000" } });
  fireEvent.change(max, { target: { value: "100" } });
  fireEvent.click(save);
  expect(addColumn).toHaveBeenCalledWith(
    expect.objectContaining({ rating: { style: "heart", color: "#ff0000", max: 100 } }),
    undefined
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("prefills the header edit form and closes an unchanged save without writing", async () => {
  const { updateColumn, renameColumn } = setup();
  const form = await openEdit();
  expect(form.getByLabelText("Name")).toHaveProperty("value", "Score");
  expect(form.getByRole("button", { name: "Flag", pressed: true })).toBeDefined();
  expect(form.getByLabelText("Rating color")).toHaveProperty("value", "#15803d");
  expect(form.getByRole("spinbutton", { name: "Maximum rating" })).toHaveProperty("value", "8");
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(updateColumn).not.toHaveBeenCalled();
  expect(renameColumn).not.toHaveBeenCalled();
});

it("closes a reverted edit without overwriting a peer's settings or name", async () => {
  const { updateColumn, renameColumn, showPeerColumn } = setup();
  const form = await openEdit();
  const max = form.getByRole("spinbutton", { name: "Maximum rating" });
  fireEvent.change(max, { target: { value: "6" } });
  fireEvent.change(max, { target: { value: "8" } });
  showPeerColumn({ ...RATING_COLUMN, name: "Review", rating: { style: "heart", color: "#d12345", max: 4 } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(updateColumn).not.toHaveBeenCalled();
  expect(renameColumn).not.toHaveBeenCalled();
});

it("treats omitted rating settings as defaults without writing them back", async () => {
  const { updateColumn } = setup({ ...RATING_COLUMN, rating: undefined });
  const form = await openEdit();
  expect(form.getByRole("button", { name: "Star", pressed: true })).not.toBeNull();
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(updateColumn).not.toHaveBeenCalled();
});

it("keeps edited settings open on a rejected save and retries the same patch", async () => {
  const { updateColumn, renameColumn } = setup();
  updateColumn.mockRejectedValueOnce(new BridgeError("validation", "Cannot change this rating."));
  const form = await openEdit();
  const max = form.getByRole("spinbutton", { name: "Maximum rating" });
  fireEvent.click(form.getByRole("button", { name: "Smile" }));
  fireEvent.change(max, { target: { value: "1" } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  expect((await form.findByRole("alert")).textContent).toBe("Cannot change this rating.");
  expect(max).toHaveProperty("value", "1");
  expect(form.getByRole("button", { name: "Smile", pressed: true })).toBeDefined();
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(updateColumn).toHaveBeenCalledTimes(2);
  expect(updateColumn).toHaveBeenNthCalledWith(2, "score", { rating: { style: "smile", max: 1 } });
  expect(renameColumn).not.toHaveBeenCalled();
});

it("localizes accessible rating choices in Russian", async () => {
  setup(RATING_COLUMN, "ru");
  const form = await openCreate("Рейтинг", "Добавить колонку");
  expect(form.getByLabelText("Цвет рейтинга")).toHaveProperty("type", "color");
  expect(form.getByRole("group", { name: "Стиль рейтинга" })).not.toBeNull();
  expect(form.getByRole("button", { name: "Звезда", pressed: true })).not.toBeNull();
});
