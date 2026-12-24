// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BridgeError, DatabaseImportWizard, DocblocksI18nProvider, Editor, EditorProvider } from "docblocks-react-ui";
import type { DatabaseBridge, ImportJob, TableRef } from "docblocks-react-ui";
import { File } from "node:buffer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { createMemoryDatabaseBridge, withFormulaProjection, withReaderProjection } from "../src/memory-bridge";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const NAME = "Imported inventory";
const CSV = "code,label\n00123,North depot\n";

type Doc = ReturnType<typeof createDoc>;

if (typeof Range.prototype.getBoundingClientRect !== "function") {
  Range.prototype.getBoundingClientRect = () =>
    ({
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => null,
    }) as DOMRect;
}

function openPicker(blockId: string) {
  const page = document.querySelector<HTMLElement>('[data-slot="docblocks/page"]')!;
  page.focus();
  const inner = page.querySelector<HTMLElement>(`[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`)!;
  const range = document.createRange();
  range.setStart(inner, 0);
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.keyDown(page, { key: "/", code: "Slash" });
  const database = screen.getByRole("menuitem", { name: "Database" });
  const index = screen.getAllByRole("menuitem").indexOf(database);
  for (let i = 0; i < index; i += 1) fireEvent.keyDown(page, { key: "ArrowDown", code: "ArrowDown" });
  fireEvent.keyDown(page, { key: "Enter", code: "Enter" });
}

function gate() {
  let release!: () => void;
  let reached!: (job: ImportJob) => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const checkpoint = new Promise<ImportJob>((resolve) => (reached = resolve));
  return {
    checkpoint,
    release,
    importCheckpoint: async (job: ImportJob) => {
      if (job.state === "running" && job.processed === job.total && job.total > 0) {
        reached(job);
        await blocked;
      }
    },
  };
}

function linkedTables(doc: Doc) {
  return doc.getChildren(doc.meta.id).flatMap((id) => {
    const block = doc.getBlock(id);
    return block?.type === "database" ? [block.attrs.tableId] : [];
  });
}

async function startImport() {
  fireEvent.click(await screen.findByRole("button", { name: "Import table" }));
  fireEvent.change(screen.getByLabelText("Choose file"), {
    target: { files: [new File([CSV], "inventory.csv", { type: "text/csv" })] },
  });
  await screen.findByText("Full-range totals");
  const sample = within(screen.getByRole("table", { name: "Sample rows" }));
  expect(sample.getByRole("cell", { name: "00123" })).toBeTruthy();
  expect(sample.getByRole("cell", { name: "North depot" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Table name"), { target: { value: NAME } });
  fireEvent.click(screen.getByRole("button", { name: "Create table" }));
}

async function assertPublished(bridge: DatabaseBridge, jobId: string) {
  const projected = await bridge.openProjection!(OFFER);
  const imports = projected.extensions!.imports!;
  await waitFor(async () => expect((await imports.getImport(jobId)).state).toBe("succeeded"));
  const job = await imports.getImport(jobId);
  if (job.state !== "succeeded") throw new Error("Import did not succeed");
  expect(job.processed).toBe(1);
  expect(job.totals).toEqual({ createdRows: 1, skippedRows: 0, skippedCells: 0 });
  expect(await projected.listTables()).toEqual([job.tableRef]);
  const snapshot = await projected.snapshotTable(job.tableRef.id, {});
  const columns = snapshot.columns;
  const code = columns.find((column) => column.name === "code");
  const label = columns.find((column) => column.name === "label");
  expect(code).toBeDefined();
  expect(label).toBeDefined();
  expect(snapshot.page.rows).toHaveLength(1);
  expect(snapshot.page.rows[0]!.cells).toMatchObject({ [code!.id]: "00123", [label!.id]: "North depot" });
  return job.tableRef;
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

describe("catalog import host grants", () => {
  it.each(["revoked", "unmounted", "replaced"] as const)(
    "publishes a complete table without linking after %s",
    async (change) => {
      const barrier = gate();
      const bridge = withFormulaProjection(
        createMemoryDatabaseBridge({ importCheckpoint: barrier.importCheckpoint }),
        true,
        {
          ownerId: "owner",
          canImport: true,
        }
      );
      const doc = createDoc({ id: "document", createdAt: "2026-01-01T00:00:00.000Z" });
      const blockId = doc.insertBlock("paragraph");
      const second = createDoc({ id: "second", createdAt: "2026-01-01T00:00:00.000Z" });
      second.insertBlock("paragraph");
      const tree = (current: Doc, mode: "edit" | "view") => (
        <DocblocksI18nProvider locale="en">
          <EditorProvider key={current.meta.id} doc={current} databaseBridge={bridge} databaseCanImport mode={mode}>
            <Editor />
          </EditorProvider>
        </DocblocksI18nProvider>
      );
      const rendered = render(tree(doc, "edit"));
      openPicker(blockId);
      expect(doc.getText(blockId)).toBe("/");
      const writes = vi.fn();
      const secondWrites = vi.fn();
      const unsubscribe = doc.onChange(writes);
      const unsubscribeSecond = second.onChange(secondWrites);
      await startImport();
      const pending = await barrier.checkpoint;
      expect(await (await bridge.openProjection!(OFFER)).listTables()).toEqual([]);
      if (change === "revoked") rendered.rerender(tree(doc, "view"));
      if (change === "unmounted") rendered.unmount();
      if (change === "replaced") rendered.rerender(tree(second, "edit"));
      await act(async () => barrier.release());
      await assertPublished(bridge, pending.jobId);
      // Cover the next one-second status poll, not just the service commit.
      const deadline = Date.now() + 1250;
      do {
        await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 50)));
        expect(screen.queryByRole("button", { name: "Select table" })).toBeNull();
      } while (Date.now() < deadline);
      expect(writes).not.toHaveBeenCalled();
      expect(secondWrites).not.toHaveBeenCalled();
      expect(linkedTables(doc)).toEqual([]);
      expect(linkedTables(second)).toEqual([]);
      unsubscribe();
      unsubscribeSecond();
    }
  );

  it("allows catalog import and navigation without editing a reader document", async () => {
    const barrier = gate();
    const bridge = withReaderProjection(createMemoryDatabaseBridge({ importCheckpoint: barrier.importCheckpoint }), {
      ownerId: "owner",
      canImport: true,
    });
    const doc = createDoc({ id: "reader", createdAt: "2026-01-01T00:00:00.000Z" });
    doc.insertBlock("paragraph");
    const writes = vi.fn();
    const selected = vi.fn<(table: TableRef) => void>();
    const unsubscribe = doc.onChange(writes);
    render(
      <DocblocksI18nProvider locale="en">
        <EditorProvider doc={doc} databaseBridge={bridge} mode="view">
          <Editor />
        </EditorProvider>
        <DatabaseImportWizard bridge={bridge} canImport onSelect={selected} />
      </DocblocksI18nProvider>
    );
    await startImport();
    const pending = await barrier.checkpoint;
    await act(async () => barrier.release());
    const table = await assertPublished(bridge, pending.jobId);
    expect(selected).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Select table" }, { timeout: 5000 }));
    await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith(table));
    expect(writes).not.toHaveBeenCalled();
    expect(linkedTables(doc)).toEqual([]);
    unsubscribe();
  });

  it("recovers a lost start response through the client job ID without resubmitting", async () => {
    const barrier = gate();
    const bridge = withFormulaProjection(
      createMemoryDatabaseBridge({ importCheckpoint: barrier.importCheckpoint }),
      true
    );
    const handle = await bridge.openProjection!(OFFER);
    const imports = handle.extensions!.imports!;
    const send = imports.startImport;
    const start = vi.spyOn(imports, "startImport").mockImplementation(async (input, ctx) => {
      await send(input, ctx);
      throw new BridgeError("timeout", "Lost response.");
    });
    const status = vi.spyOn(imports, "getImport");
    render(
      <DocblocksI18nProvider locale="en">
        <DatabaseImportWizard bridge={bridge} canImport onSelect={vi.fn()} />
      </DocblocksI18nProvider>
    );
    await startImport();
    const pending = await barrier.checkpoint;
    expect(status).toHaveBeenCalledWith(pending.jobId);
    expect(start.mock.calls[0]![0].jobId).toBe(pending.jobId);
    expect(await handle.listTables()).toEqual([]);
    await act(async () => barrier.release());
    await screen.findByRole("button", { name: "Select table" }, { timeout: 5000 });
    expect(start).toHaveBeenCalledTimes(1);
    await assertPublished(bridge, pending.jobId);
  });

  it("does not offer catalog import to a document-only host", async () => {
    const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true, { ownerId: "owner", canImport: true });
    const openProjection = vi.spyOn(bridge, "openProjection");
    const doc = createDoc({ id: "document", createdAt: "2026-01-01T00:00:00.000Z" });
    const blockId = doc.insertBlock("paragraph");
    render(
      <DocblocksI18nProvider locale="en">
        <EditorProvider doc={doc} databaseBridge={bridge} databaseCanImport={false}>
          <Editor />
        </EditorProvider>
      </DocblocksI18nProvider>
    );
    openPicker(blockId);
    const writes = vi.fn();
    const unsubscribe = doc.onChange(writes);
    expect(screen.getByRole("textbox", { name: /Search tables/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
    expect(openProjection).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    expect(linkedTables(doc)).toEqual([]);
    unsubscribe();
  });
});
