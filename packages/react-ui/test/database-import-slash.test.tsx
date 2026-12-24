// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useTranslation } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";

import { useState } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, DatabaseImportWizardProps, TableRef } from "../src/database";
import { EditorProvider } from "../src/editor-provider";
import { DocblocksI18nProvider } from "../src/i18n";

const IMPORTED: TableRef = { id: "imported", name: "Imported", revision: "rev-1" };
const EXISTING: TableRef = { id: "existing", name: "Existing", revision: "rev-1" };
let selectFromWizard: DatabaseImportWizardProps["onSelect"] | undefined;

// The wizard owns the import workflow. Retain its host callback to exercise late delivery after teardown.
vi.mock("../src/database", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/database")>();
  function DatabaseImportWizard({ bridge, canImport, onSelect }: DatabaseImportWizardProps) {
    const { i18n } = useTranslation();
    const [opened, setOpened] = useState(false);
    if (!canImport || bridge.extensions?.imports === undefined) return null;
    if (opened) {
      return (
        <button type="button" onClick={() => void onSelect(IMPORTED)}>
          Link imported table
        </button>
      );
    }
    const launch = () => {
      selectFromWizard = onSelect;
      setOpened(true);
    };
    return (
      <button type="button" onClick={launch}>
        {i18n.language === "ru" ? "Импорт" : "Import"}
      </button>
    );
  }
  return { ...actual, DatabaseImportWizard };
});

function bridgeWithImport(): DatabaseBridge {
  return {
    ...createMemoryDatabaseBridge(),
    listTables: async () => [EXISTING],
    extensions: {
      imports: {
        stageImport: vi.fn(),
        previewImport: vi.fn(),
        startImport: vi.fn(),
        getImport: vi.fn(),
        listImports: vi.fn(),
        cancelImport: vi.fn(),
        readImportIssues: vi.fn(),
      },
    },
  };
}

function seedDoc(id: string) {
  const doc = createDoc({ id, createdAt: "2026-12-01T00:00:00.000Z" });
  return { doc, blockId: doc.insertBlock("paragraph") };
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
  expect(fireEvent.keyDown(page, { key: "/", code: "Slash" })).toBe(false);
  const database = screen.getByRole("menuitem", { name: /^(Database|База данных)$/ });
  const index = screen.getAllByRole("menuitem").indexOf(database);
  for (let i = 0; i < index; i += 1) fireEvent.keyDown(page, { key: "ArrowDown", code: "ArrowDown" });
  expect(fireEvent.keyDown(page, { key: "Enter", code: "Enter" })).toBe(false);
}

function setup({ grant, bridge = bridgeWithImport(), locale = "en" }: Setup = {}) {
  const first = seedDoc("first");
  const second = seedDoc("second");
  const tree = (options: Setup = {}, changeDoc = false) => {
    const { doc } = changeDoc ? second : first;
    return (
      <DocblocksI18nProvider locale={locale}>
        <EditorProvider
          key={doc.meta.id}
          doc={doc}
          databaseBridge={options.bridge ?? bridge}
          {...(options.grant === undefined ? {} : { databaseCanImport: options.grant })}
          mode={options.mode ?? "edit"}
        >
          <Editor />
        </EditorProvider>
      </DocblocksI18nProvider>
    );
  };
  const rendered = render(tree(grant === undefined ? {} : { grant }));
  return {
    ...first,
    second,
    renderAgain: (options: Setup, changeDoc = false) => rendered.rerender(tree(options, changeDoc)),
    unmount: rendered.unmount,
  };
}

interface Setup {
  grant?: boolean;
  bridge?: DatabaseBridge;
  mode?: "edit" | "view";
  locale?: string;
}

function linkedTables(doc: ReturnType<typeof createDoc>) {
  return doc.getChildren(doc.meta.id).flatMap((id) => {
    const block = doc.getBlock(id);
    return block?.type === "database" ? [block.attrs.tableId] : [];
  });
}

async function deliverStaleSelection() {
  const stale = selectFromWizard;
  expect(stale).toBeTypeOf("function");
  await act(async () => stale?.(IMPORTED));
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  selectFromWizard = undefined;
});

it("opens a localized wizard without linking until an explicit selection and isolates picker keys", async () => {
  const { doc, blockId } = setup({ grant: true, locale: "ru" });
  openPicker(blockId);
  await screen.findByRole("menuitem", { name: "Existing" });
  const launch = screen.getByRole("button", { name: "Импорт" });
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /Поиск таблиц/ }));
  launch.focus();
  expect(fireEvent.keyDown(launch, { key: "z", code: "KeyZ", ctrlKey: true })).toBe(true);
  expect(doc.getText(blockId)).toBe("/");
  fireEvent.click(launch);
  expect(linkedTables(doc)).toEqual([]);
  const link = screen.getByRole("button", { name: "Link imported table" });
  await waitFor(() => {
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(link)).toBe(true);
  });
  const onChange = vi.fn();
  const unsubscribe = doc.onChange(onChange);
  fireEvent.click(link);
  unsubscribe();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(linkedTables(doc)).toEqual([IMPORTED.id]);
  expect(doc.getText(blockId)).toBe("");
});

it.each([false, true])("keeps the classic picker usable when import is unavailable (granted: %s)", async (grant) => {
  const bridge = grant ? { ...bridgeWithImport(), extensions: {} } : bridgeWithImport();
  const { doc, blockId } = setup({ ...(grant ? { grant } : {}), bridge });
  openPicker(blockId);
  const existing = await screen.findByRole("menuitem", { name: "Existing" });
  expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
  fireEvent.click(existing);
  expect(linkedTables(doc)).toEqual([EXISTING.id]);
});

it.each([
  "revoke",
  "read-only",
  "new bridge",
  "new doc",
  "unmount",
  "anchor edit",
  "anchor removal",
  "focus leaves the picker",
  "new pending pick",
])("does not link a selection delivered after %s", async (change) => {
  const { doc, blockId, second, renderAgain, unmount } = setup({ grant: true });
  openPicker(blockId);
  await screen.findByRole("menuitem", { name: "Existing" });
  fireEvent.click(screen.getByRole("button", { name: "Import" }));
  if (change === "revoke") renderAgain({ grant: false });
  if (change === "read-only") renderAgain({ grant: true, mode: "view" });
  if (change === "new bridge") renderAgain({ grant: true, bridge: bridgeWithImport() });
  if (change === "new doc") renderAgain({ grant: true }, true);
  if (change === "unmount") unmount();
  if (change === "anchor edit") act(() => doc.deleteText(blockId, 0, 1));
  if (change === "anchor removal") act(() => doc.removeBlock(blockId));
  if (change === "focus leaves the picker")
    act(() => document.querySelector<HTMLElement>('[data-slot="docblocks/page"]')?.focus());
  if (change === "new pending pick") {
    const button = screen.getByRole("button", { name: "Link imported table" });
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Link imported table" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Database" }));
    expect(screen.getByRole("button", { name: "Import" })).toBeTruthy();
  } else {
    expect(screen.queryByRole("button", { name: "Link imported table" })).toBeNull();
  }
  if (change === "revoke") {
    renderAgain({ grant: true });
    expect(screen.getByRole("button", { name: "Import" })).toBeTruthy();
  }
  await deliverStaleSelection();
  expect(linkedTables(doc)).toEqual([]);
  expect(linkedTables(second.doc)).toEqual([]);
  if (change === "anchor removal") expect(doc.getBlock(blockId)).toBeNull();
  else expect(doc.getText(blockId)).toBe(change === "anchor edit" ? "" : "/");
});

it.each(["inherited bridge", "same bridge", "different bridge", "explicit revoke"])(
  "scopes an inherited grant to the same bridge (%s)",
  async (kind) => {
    const outer = seedDoc("outer");
    const inner = seedDoc("inner");
    const bridge = bridgeWithImport();
    const childProps = {
      ...(kind === "different bridge" ? { databaseBridge: bridgeWithImport() } : {}),
      ...(kind === "same bridge" ? { databaseBridge: bridge } : {}),
      ...(kind === "explicit revoke" ? { databaseCanImport: false } : {}),
    };
    render(
      <EditorProvider doc={outer.doc} databaseBridge={bridge} databaseCanImport>
        <EditorProvider doc={inner.doc} {...childProps}>
          <Editor />
        </EditorProvider>
      </EditorProvider>
    );
    openPicker(inner.blockId);
    await screen.findByRole("menuitem", { name: "Existing" });
    expect(screen.queryByRole("button", { name: "Import" }) !== null).toBe(
      kind === "inherited bridge" || kind === "same bridge"
    );
  }
);
