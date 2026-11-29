// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  headerIds,
  headerLabels,
  openHeaderMenu,
  renderGrid,
  seedAudit,
  stubPointerApi,
  until,
} from "./database-system-columns.helpers";

// The system columns' localized labels: a system column (the consumer's id /
// created / updated role) stands the package's `database` catalog label in
// every display point, while the wire name stays the schema's identity.

beforeAll(stubPointerApi);

afterEach(() => cleanup());

describe("the system columns' labels over the UI locale", () => {
  it("labels the header, the menu, the columns popover, the sort and the filter pickers", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    renderGrid(bridge, seeded.tableId, { locale: "ru" });
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    // The wire names stay the schema's identity; the header stands the
    // package's Russian labels.
    expect(headerLabels()).toEqual(["Name", "ID", "Создано", "Обновлено"]);

    // The header menu's read-only name stand.
    await openHeaderMenu(seeded.columns.id);
    const systemName = "[data-slot='docblocks/database-system-name']";
    await until(() => document.querySelector(systemName) !== null, "the system name");
    expect(document.querySelector(systemName)!.textContent).toBe("ID");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await until(() => document.querySelector(systemName) === null, "the menu's close");

    // The columns popover: the row's label over the move / visibility names.
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-columns']")!);
    const moveSlot = `[data-slot='docblocks/database-column-move'][data-column-id='${seeded.columns.created}']`;
    await until(() => document.querySelector(moveSlot) !== null, "the columns popover");
    const move = document.querySelector<HTMLElement>(moveSlot)!;
    const visibility = document.querySelector<HTMLElement>(
      `[data-slot='docblocks/database-column-visibility'][data-column-id='${seeded.columns.created}']`
    )!;
    expect(move.getAttribute("aria-label")).toBe("Переместить Создано");
    expect(visibility.getAttribute("aria-label")).toBe("Показать Создано");
    expect(move.closest("div")!.textContent).toContain("Создано");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await until(() => document.querySelector(moveSlot) === null, "the columns popover's close");

    // The sort menu: the picked system key stands the localized label.
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-sort']")!);
    const addSort = "[data-slot='docblocks/sort-add']";
    await until(() => document.querySelector(addSort) !== null, "the sort menu");
    fireEvent.click(document.querySelector<HTMLElement>(addSort)!);
    const sortColumn = "[data-slot='docblocks/sort-column']";
    await until(() => document.querySelector(sortColumn) !== null, "the sort key");
    fireEvent.click(document.querySelector<HTMLElement>(sortColumn)!);
    const sortOption = `[data-slot='docblocks/sort-column-option'][data-column-id='${seeded.columns.created}']`;
    await until(() => document.querySelector(sortOption) !== null, "the sort picker's options");
    expect(document.querySelector(sortOption)!.textContent).toBe("Создано");
    fireEvent.click(document.querySelector<HTMLElement>(sortOption)!);
    await until(() => document.querySelector(sortOption) === null, "the sort picker's close");
    expect(document.querySelector<HTMLElement>(sortColumn)!.textContent).toBe("Создано");
    expect(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-move']")!.getAttribute("aria-label")).toBe(
      "Переместить Создано"
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    await until(() => document.querySelector("[data-slot='docblocks/sort-builder']") === null, "the sort menu's close");

    // The filter builder: the condition's field stands the localized label.
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-filter']")!);
    const addCondition = "[data-slot='docblocks/filter-add-condition']";
    await until(() => document.querySelector(addCondition) !== null, "the filter menu");
    fireEvent.click(document.querySelector<HTMLElement>(addCondition)!);
    const fieldTrigger = "[data-slot='docblocks/filter-column']";
    await until(() => document.querySelector(fieldTrigger) !== null, "the condition's field");
    expect(document.querySelector<HTMLElement>(fieldTrigger)!.textContent).toBe("Name");
    fireEvent.click(document.querySelector<HTMLElement>(fieldTrigger)!);
    const fieldOption = `[data-slot='docblocks/filter-column-option'][data-column-id='${seeded.columns.updated}']`;
    await until(() => document.querySelector(fieldOption) !== null, "the field picker's options");
    expect(document.querySelector(fieldOption)!.textContent).toBe("Обновлено");
    fireEvent.click(document.querySelector<HTMLElement>(fieldOption)!);
    await until(() => document.querySelector(fieldOption) === null, "the field picker's close");
    expect(document.querySelector<HTMLElement>(fieldTrigger)!.textContent).toBe("Обновлено");
  });
});
