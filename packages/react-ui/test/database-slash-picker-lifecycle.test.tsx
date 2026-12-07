// @vitest-environment jsdom
// The slash Database picker's bridge lifetime: the bridge can drop while the
// picker stands open (the consumer removes it mid-gesture) — the gate must
// stand ahead of every picker hook (the hook order stays intact) and the
// in-flight create's commit must drop over the removal.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import type { DatabaseBridge, MutationReceipt, TableRef } from "../src/database/bridge";
import { DatabaseSlashPicker } from "../src/editing/slash/DatabaseSlashPicker";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

/** Waits for the picker's async load to settle. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => cleanup());

describe("the slash Database picker's bridge lifetime", () => {
  /** A bridge with two seeded tables + a spied `createTable`. */
  function mockBridge() {
    const tables: TableRef[] = [
      { id: "t-demo", name: "Demo", revision: "rev-1" },
      { id: "t-zebra", name: "Zebra Board", revision: "rev-1" },
    ];
    const base = createMemoryDatabaseBridge();
    const createTable = vi.fn(
      async (input: { name: string; system?: boolean }): Promise<MutationReceipt<TableRef>> => ({
        operationId: "op-life",
        txId: "tx-life",
        committedSeq: 1,
        result: { id: `t-${input.name.toLowerCase().replace(/\s+/g, "-")}`, name: input.name, revision: "rev-1" },
        revisions: {},
      })
    );
    const bridge: DatabaseBridge = { ...base, listTables: async () => tables, createTable };
    return { bridge, createTable };
  }

  /** The picker's slot (an optional `data-table-id` filter). */
  const slot = (name: string, tableId?: string) =>
    document.querySelector(
      tableId === undefined
        ? `[data-slot='docblocks/${name}']`
        : `[data-slot='docblocks/${name}'][data-table-id="${tableId}"]`
    );

  it("the bridge removal while the picker stands open drops it without a hook-order violation (and the picker returns with the bridge)", async () => {
    const { bridge } = mockBridge();
    const doc = createDoc({ id: "doc-drop", createdAt: CREATED_AT });
    const view = (databaseBridge?: DatabaseBridge) => (
      <EditorProvider doc={doc} databaseBridge={databaseBridge}>
        <DatabaseSlashPicker onCommit={vi.fn()} onCancel={vi.fn()} />
      </EditorProvider>
    );
    const utils = render(view(bridge));
    await settle();
    expect(slot("slash-database-table", "t-demo")).not.toBeNull();

    // The consumer drops the bridge mid-gesture: the gate stands ahead of
    // every hook — the render must not violate the hook order.
    expect(() => utils.rerender(view(undefined))).not.toThrow();
    expect(slot("slash-database-picker")).toBeNull();

    // The bridge returns: the panel remounts with fresh state and reloads
    // the tables (the picker stands whole again).
    utils.rerender(view(bridge));
    await settle();
    expect(slot("slash-database-table", "t-demo")).not.toBeNull();
    expect(slot("slash-database-table", "t-zebra")).not.toBeNull();
  });

  it("the bridge removal over the in-flight create drops the commit (the cancelled gesture inserts nothing)", async () => {
    let releaseCreate: () => void = () => {};
    const { bridge, createTable } = mockBridge();
    const slowBridge: DatabaseBridge = {
      ...bridge,
      createTable: async (input: Parameters<typeof createTable>[0]) => {
        await new Promise<void>((resolve) => {
          releaseCreate = () => resolve();
        });
        return createTable(input);
      },
    };
    const doc = createDoc({ id: "doc-drop-create", createdAt: CREATED_AT });
    const onCommit = vi.fn();
    const view = (databaseBridge?: DatabaseBridge) => (
      <EditorProvider doc={doc} databaseBridge={databaseBridge}>
        <DatabaseSlashPicker onCommit={onCommit} onCancel={vi.fn()} />
      </EditorProvider>
    );
    const utils = render(view(slowBridge));
    await settle();

    // Open the form, type the name, commit — the create is in flight.
    fireEvent.click(slot("slash-database-create-new")!);
    await settle();
    fireEvent.change(slot("slash-database-name")!, { target: { value: "Ghost" } });
    fireEvent.keyDown(slot("slash-database-name")!, { key: "Enter" });

    // The bridge drops while the create is in flight: the panel unmounts
    // (the gate returns null) — the commit must not run over the removal.
    expect(() => utils.rerender(view(undefined))).not.toThrow();
    act(() => {
      releaseCreate();
    });
    await settle();
    expect(createTable).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
