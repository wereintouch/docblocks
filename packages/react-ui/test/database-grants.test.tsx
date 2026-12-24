// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseTableGrants } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import { openFormulaMenu } from "./database-formula-menu.helpers";
import { flush, seed } from "./database-stream-recovery.helpers";
import { stubPointerApi } from "./database-system-columns.helpers";

const EDIT_GRANTS: DatabaseTableGrants = {
  read: true,
  editData: true,
  saveCommonView: false,
  managePersonalViews: false,
};

const NO_READ = { ...EDIT_GRANTS, read: false };
const NO_EDIT = { ...EDIT_GRANTS, editData: false };

function slot(name: string) {
  return document.querySelector(`[data-slot='docblocks/database-${name}']`);
}

function linkedDoc(tableId: string) {
  const doc = createDoc();
  doc.insertBlock("database", { tableId });
  return doc;
}

afterEach(cleanup);

it("does not negotiate a standalone grid when the read grant is denied", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  const openProjection = vi.spyOn(bridge, "openProjection");
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  render(<DatabaseTable bridge={bridge} tableId={tableId} grants={NO_READ} />);
  await act(flush);
  expect(openProjection).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(slot("grid")).toBeNull();
});

it("keeps standalone data visible but removes editing controls when editData is revoked", async () => {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seed(bridge);
  const { rerender } = render(<DatabaseTable bridge={bridge} tableId={tableId} grants={EDIT_GRANTS} />);
  await screen.findByText("Alice");
  expect(slot("add-row")).not.toBeNull();
  rerender(<DatabaseTable bridge={bridge} tableId={tableId} grants={NO_EDIT} />);
  expect(screen.getByText("Alice")).not.toBeNull();
  expect(slot("add-row")).toBeNull();
});

it("a memoized checkbox stops writing when editData is revoked without remounting", async () => {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seed(bridge);
  await bridge.createColumn(
    tableId,
    { column: { name: "Done", type: "boolean", position: 1, nullable: true } },
    newMutationContext()
  );
  const writes = vi.spyOn(bridge, "batchRows");
  const grid = (grants: DatabaseTableGrants) => <DatabaseTable bridge={bridge} tableId={tableId} grants={grants} />;
  const { rerender } = render(grid(EDIT_GRANTS));
  await screen.findByText("Alice");
  const checkbox = slot("cell-checkbox-wrap")!;
  fireEvent.pointerDown(checkbox, { button: 0 });
  fireEvent.pointerUp(checkbox);
  rerender(grid(NO_EDIT));
  expect(slot("cell-checkbox-wrap")).toBe(checkbox);
  fireEvent.doubleClick(checkbox);
  await act(flush);
  expect(writes).not.toHaveBeenCalled();
  rerender(grid(EDIT_GRANTS));
  expect(slot("cell-checkbox-wrap")).toBe(checkbox);
  fireEvent.doubleClick(checkbox);
  await act(flush);
  expect(writes).toHaveBeenCalledOnce();
});

it("preserves classic editing without a standalone grant", async () => {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seed(bridge);
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await screen.findByText("Alice");
  expect(slot("add-row")).not.toBeNull();
});

it("requires an edit grant for the projected formula editor", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  const { rerender } = render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await screen.findByText("Alice");
  stubPointerApi();
  await openFormulaMenu();
  expect(document.querySelector('[data-column-entry="formula"]')).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  rerender(<DatabaseTable bridge={bridge} tableId={tableId} grants={EDIT_GRANTS} />);
  await openFormulaMenu();
  await waitFor(() => expect(document.querySelector('[data-column-entry="formula"]')).not.toBeNull());
});

it.each([NO_READ, undefined])("withholds a linked grid when its resolver returns %j", async (grants) => {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seed(bridge);
  const describeProtocol = vi.spyOn(bridge, "describeProtocol");
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  const resolve = vi.fn(() => grants);
  render(
    <EditorProvider doc={linkedDoc(tableId)} databaseBridge={bridge} databaseTableGrants={resolve}>
      <Editor />
    </EditorProvider>
  );
  await act(flush);
  expect(resolve).toHaveBeenCalledWith(tableId);
  expect(describeProtocol).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(slot("grid")).toBeNull();
});

it.each(["inherited", "same", "different"])(
  "inherits a resolver only for the same bridge (child uses %s bridge)",
  async (kind) => {
    const bridge = createMemoryDatabaseBridge();
    const effectiveBridge = kind === "different" ? createMemoryDatabaseBridge() : bridge;
    const childBridge = kind === "inherited" ? undefined : effectiveBridge;
    const { tableId } = await seed(effectiveBridge);
    const resolve = vi.fn(() => NO_EDIT);
    render(
      <EditorProvider doc={createDoc()} databaseBridge={bridge} databaseTableGrants={resolve}>
        <EditorProvider doc={linkedDoc(tableId)} databaseBridge={childBridge}>
          <Editor />
        </EditorProvider>
      </EditorProvider>
    );
    await screen.findByText("Alice");
    if (kind !== "different") {
      expect(resolve).toHaveBeenCalledWith(tableId);
      expect(slot("add-row")).toBeNull();
    } else {
      expect(resolve).not.toHaveBeenCalled();
      expect(slot("add-row")).not.toBeNull();
    }
  }
);
