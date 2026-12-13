// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, seed } from "./database-stream-recovery.helpers";

Element.prototype.hasPointerCapture = vi.fn(() => false);
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.scrollIntoView = vi.fn();
afterEach(cleanup);

it("opens new and selected existing formulas from grid menus and closes accessibly", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  const handle = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
  const formulas = handle.extensions!.formulas!;
  for (const [name, value] of [
    ["First", "1"],
    ["Second", "2"],
  ] as const) {
    const { schemaRevision } = await handle.describeTable(tableId);
    await formulas.saveFormula(
      tableId,
      {
        name,
        expr: { kind: "literal", type: "integer", value },
        registryVersion: "registry-1",
        expectedSchemaRevision: schemaRevision,
      },
      ctx()
    );
  }
  const schema = await handle.describeTable(tableId);
  const second = schema.columns.find(({ name }) => name === "Second")!;
  render(
    <DatabaseTable
      bridge={bridge}
      tableId={tableId}
      grants={{ read: true, editData: true, saveCommonView: false, managePersonalViews: false }}
    />
  );
  await screen.findByText("Second");
  const plainHeader = document.querySelector('[data-slot="docblocks/database-header-cell"][data-column-id]')!;
  fireEvent.pointerDown(plainHeader.querySelector('[data-slot="docblocks/database-column-menu"]')!, {
    button: 0,
    ctrlKey: false,
  });
  expect(screen.queryByRole("menuitem", { name: "Formula" })).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.pointerDown(document.querySelector('[data-slot="docblocks/database-add-column-trigger"]')!, {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByText("Formula"));
  expect(document.querySelector('[data-slot="docblocks/database-formula-name"]')).not.toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]!);
  await waitFor(() => expect(document.querySelector('[data-slot="docblocks/database-formula-editor"]')).toBeNull());
  const header = document.querySelector(`[data-slot="docblocks/database-header-cell"][data-column-id="${second.id}"]`)!;
  fireEvent.pointerDown(header.querySelector('[data-slot="docblocks/database-column-menu"]')!, {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Formula" }));
  expect(screen.getByRole("heading").textContent).toContain(second.name);
  expect(
    document.querySelector<HTMLTextAreaElement>('[data-slot="docblocks/database-formula-expression"]')?.value
  ).toBe("2");
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  await waitFor(() => expect(document.querySelector('[data-slot="docblocks/database-formula-editor"]')).toBeNull());
});
