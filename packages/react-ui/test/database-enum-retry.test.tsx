// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { BridgeError, DatabaseTable } from "../src";
import type { DatabaseBridge, MutationContext } from "../src";
import { newMutationContext } from "../src/database/use-database-table";

/**
 * The enum column's options form over the commit's retry: the options'
 * commit and the column's rename stand separate commits, so a refused
 * rename can fail a save after the option creates already landed. The
 * retry must save the created option over its issued row id — never a
 * second create — and a second Save press while the commit is in flight
 * stands a no-op.
 */

// The radix primitives drive the grid's interactions through the
// pointer-capture API, which jsdom does not implement.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => cleanup());

function ctx(): MutationContext {
  return newMutationContext();
}

interface SeededEnumGrid {
  bridge: DatabaseBridge;
  tableId: string;
  statusesId: string;
  statusColumnId: string;
}

/** Seeds the grid's table over the bridge: an enum `Status` column over a
 *  `Statuses` options table with the `todo` / `active` options. */
async function seedEnumGrid(): Promise<SeededEnumGrid> {
  const bridge = createMemoryDatabaseBridge();
  const tableId = (await bridge.createTable({ name: "Tasks" }, ctx())).result.id;
  const statusesId = (await bridge.createTable({ name: "Statuses" }, ctx())).result.id;
  const optionName = (
    await bridge.createColumn(
      statusesId,
      { column: { name: "name", type: "text", position: 0, nullable: true } },
      ctx()
    )
  ).result.id;
  for (const label of ["todo", "active"]) {
    await bridge.batchRows(
      statusesId,
      { ops: [{ op: "create", row: { [optionName]: label }, beforeRowId: null }] },
      ctx()
    );
  }
  const statusColumnId = (
    await bridge.createColumn(
      tableId,
      {
        column: {
          name: "Status",
          type: "text",
          position: 0,
          nullable: true,
          reference: { kind: "enum", tableId: statusesId, many: false },
        },
      },
      ctx()
    )
  ).result.id;
  return { bridge, tableId, statusesId, statusColumnId };
}

/** The bridge over the consumer's one-time rename refusal (the first
 *  `updateColumn` over the enum's column rejects; the later ones stand the
 *  underlying bridge) + the optional negotiation stand without
 *  `mixedBatch` (the legacy sequential commit's stand). */
function refusingBridge(bridge: DatabaseBridge, columnId: string, legacy = false): DatabaseBridge {
  let refused = false;
  return {
    ...bridge,
    describeProtocol: async () => {
      const descriptor = await bridge.describeProtocol();
      if (!legacy) return descriptor;
      return {
        ...descriptor,
        capabilities: descriptor.capabilities.filter((capability) => capability !== "mixedBatch"),
      };
    },
    updateColumn: async (targetTableId, targetColumnId, patch, mutation) => {
      if (targetColumnId === columnId && !refused) {
        refused = true;
        throw new BridgeError("validation", "the consumer refuses the rename");
      }
      return bridge.updateColumn(targetTableId, targetColumnId, patch, mutation);
    },
  };
}

/** The options table's labels in the stored row order. */
async function optionLabels(bridge: DatabaseBridge, tableId: string): Promise<string[]> {
  const page = await bridge.snapshotTable(tableId, {});
  return page.page.rows.map((row) => String(Object.values(row.cells)[0]));
}

/** The enum column's menu → the options' form (the header's own press
 *  stands the menu). */
async function openEnumOptionsForm(statusColumnId: string): Promise<void> {
  fireEvent.pointerDown(
    document.querySelector<HTMLElement>(
      `[data-column-id="${statusColumnId}"] [data-slot="docblocks/database-column-menu"]`
    )!,
    { clientX: 10, clientY: 5 }
  );
  await waitFor(() =>
    expect(document.querySelector("[data-slot='docblocks/database-column-edit-options']")).not.toBeNull()
  );
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-column-edit-options']")!);
  await waitFor(() =>
    expect(document.querySelector("[data-slot='docblocks/database-add-column-form']")).not.toBeNull()
  );
}

/** The options' add's entry + the new row's label. */
function addOption(name: string): void {
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-enum-option-add']")!);
  const inputs = document.querySelectorAll<HTMLInputElement>("[data-slot='docblocks/database-enum-option-name']");
  fireEvent.change(inputs[inputs.length - 1]!, { target: { value: name } });
}

function pressSave(): void {
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-create']")!);
}

it("creates only one column when Save is pressed twice before the receipt", async () => {
  const base = createMemoryDatabaseBridge();
  const tableId = (await base.createTable({ name: "Tasks" }, ctx())).result.id;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending: Promise<unknown>[] = [];
  const bridge: DatabaseBridge = {
    ...base,
    createColumn(...args) {
      const create = async () => {
        await gate;
        return base.createColumn(...args);
      };
      const receipt = create();
      pending.push(receipt);
      return receipt;
    },
  };
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  const trigger = await waitFor(() => {
    const button = document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-trigger']");
    expect(button).not.toBeNull();
    return button!;
  });
  fireEvent.pointerDown(trigger, { button: 0 });
  fireEvent.click(document.querySelector<HTMLElement>("[data-column-entry='text']")!);
  fireEvent.change(document.querySelector<HTMLInputElement>("[data-slot='docblocks/database-add-column-name']")!, {
    target: { value: "Title" },
  });
  pressSave();
  pressSave();
  await act(async () => {
    release();
    await Promise.all(pending);
  });
  expect((await base.describeTable(tableId)).columns.map(({ name }) => name)).toEqual(["Title"]);
  expect(document.querySelector("[data-slot='docblocks/database-add-column-form']")).toBeNull();
});

describe("the enum column's options form over the commit's retry", () => {
  it.each([
    { name: "the mixed batch", legacy: false },
    { name: "the legacy sequential commits", legacy: true },
  ])("the retry after a refused rename saves the created option once (%s)", async ({ legacy }) => {
    const seeded = await seedEnumGrid();
    const bridge = refusingBridge(seeded.bridge, seeded.statusColumnId, legacy);
    render(<DatabaseTable bridge={bridge} tableId={seeded.tableId} />);
    await waitFor(() =>
      expect(
        document.querySelector(
          `[data-column-id="${seeded.statusColumnId}"] [data-slot="docblocks/database-column-menu"]`
        )
      ).not.toBeNull()
    );
    await openEnumOptionsForm(seeded.statusColumnId);
    addOption("done");
    fireEvent.change(document.querySelector<HTMLInputElement>("[data-slot='docblocks/database-add-column-name']")!, {
      target: { value: "States" },
    });

    // The first save: the options' commit lands, the rename refuses — the
    // form stands open with the cause.
    pressSave();
    await waitFor(() =>
      expect(document.querySelector("[data-slot='docblocks/database-add-column-error']")).not.toBeNull()
    );

    // The retry: the created option stands its issued row id — the second
    // save closes over a single `done` row and the rename lands.
    pressSave();
    await waitFor(() => expect(document.querySelector("[data-slot='docblocks/database-add-column-form']")).toBeNull());
    expect(await optionLabels(bridge, seeded.statusesId)).toEqual(["todo", "active", "done"]);
    const described = await bridge.describeTable(seeded.tableId);
    expect(described.columns.find((column) => column.id === seeded.statusColumnId)?.name).toBe("States");
  });

  it("the second Save press while the commit is in flight stands a no-op", async () => {
    const seeded = await seedEnumGrid();
    render(<DatabaseTable bridge={seeded.bridge} tableId={seeded.tableId} />);
    await waitFor(() =>
      expect(
        document.querySelector(
          `[data-column-id="${seeded.statusColumnId}"] [data-slot="docblocks/database-column-menu"]`
        )
      ).not.toBeNull()
    );
    await openEnumOptionsForm(seeded.statusColumnId);
    addOption("done");

    // The double press: both presses stand before the first commit's first
    // await resolves — the in-flight guard stands the second a no-op.
    pressSave();
    pressSave();
    await waitFor(() => expect(document.querySelector("[data-slot='docblocks/database-add-column-form']")).toBeNull());
    expect(await optionLabels(seeded.bridge, seeded.statusesId)).toEqual(["todo", "active", "done"]);
  });
});
