// @vitest-environment jsdom
// The `reset` signal's stand: the local page stands discarded at once (the
// rows, the schema, the pending row, the cursor, the revisions) — the
// permission's revocation stands no stale visibility over the re-snapshot's
// gap — the old subscription stands off, the pre-reset write tails stand
// retired (the session's generation), and the fresh snapshot's outcome
// stands separately (the allowed response's page, the forbidden's death).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";
import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { BridgeError } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import {
  CREATED_AT,
  ctx,
  deferred,
  flush,
  invalidateOf,
  seed,
  until,
  wrapMemoryBridge,
} from "./database-stream-recovery.helpers";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

describe("the `reset` signal's discard stand", () => {
  it("the `permission_lost` reset discards the page at once (the interval stands empty, the stale work retired, the re-snapshot carries the missed write)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    const wrapped = wrapMemoryBridge(real, async (call) => {
      // The event's refetch's + the re-snapshot's reads stand gated (the
      // interval's stand).
      if (call >= 2) await gate;
    });
    const { result } = renderHook(() => useDatabaseTable(wrapped.bridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.revisionOf(seeded.rowIds[0]!)).toBeDefined();

    // The peer's write over the live stream (the envelope stands the
    // refetch — gated); the access's revocation stands over the pending
    // read.
    await real.batchRows(
      seeded.tableId,
      { ops: [{ op: "create", row: { [seeded.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
    act(() => {
      wrapped.observers[0]!.reset({ code: "permission_lost" });
    });
    // The page stands discarded at once (the interval's stand: the hook's
    // empty, the revisions' cleared, the old subscription's off).
    expect(result.current.phase).toBe("loading");
    expect(result.current.rows).toEqual([]);
    expect(result.current.table).toBeNull();
    expect(result.current.pendingRow).toBeNull();
    expect(result.current.nextCursor).toBeNull();
    expect(result.current.revisionOf(seeded.rowIds[0]!)).toBeUndefined();
    expect(result.current.error).toBeNull();
    expect(wrapped.unsubs).toBe(1);

    // The old subscription's queued delivery: the generation's staleness
    // stands the drop — no state over the gap.
    act(() => {
      wrapped.observers[0]!.event(invalidateOf(seeded.tableId, 99, 98));
    });
    await flush();
    expect(result.current.phase).toBe("loading");
    expect(result.current.rows).toEqual([]);

    // The allowed response stands the fresh page (the re-snapshot's carry
    // of the missed write).
    release();
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows.map((row) => row.cells[seeded.nameColumnId])).toEqual(["Alice", "Bob", "Carol"]);
    expect(result.current.revisionOf(seeded.rowIds[0]!)).toBeDefined();
    expect(result.current.error).toBeNull();
    expect(wrapped.observers).toHaveLength(2);
  });

  it("the grid stands the loading's surface over the reset's interval (no stale rows over the revoked access)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    const wrapped = wrapMemoryBridge(real, async (call) => {
      // The bootstrap's + the filter's reads stand; the refetch's + the
      // re-snapshot's reads stand gated (the interval's stand).
      if (call >= 3) await gate;
    });

    const doc = createDoc({ id: "doc-reset-ui", createdAt: CREATED_AT });
    const db = doc.insertBlock("database", { tableId: seeded.tableId });
    render(
      <EditorProvider doc={doc} databaseBridge={wrapped.bridge}>
        <Editor />
      </EditorProvider>
    );
    const block = () =>
      document.querySelector<HTMLElement>("[data-slot='docblocks/block'][data-block-type='database']");
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    expect(block()!.textContent).toContain("Alice");
    expect(block()!.textContent).toContain("Bob");

    // The same table's filter change: the re-subscription's stand (the
    // identity's hold over the filtered page).
    act(() => {
      doc.updateBlock(db, {
        filter: { logic: "and", conditions: [{ columnId: seeded.nameColumnId, op: "is", value: "Alice" }] },
      });
    });
    await until(
      () => (block()!.textContent ?? "").includes("Alice") && !block()!.textContent!.includes("Bob"),
      "the filtered page"
    );
    expect(document.querySelector("[data-slot='docblocks/database-grid']")).not.toBeNull();

    // The peer's write stands the refetch (gated); the access's revocation
    // stands over the re-subscribed stream.
    await real.batchRows(
      seeded.tableId,
      { ops: [{ op: "create", row: { [seeded.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
    act(() => {
      // The reset stands over the re-subscribed stream (the last observer).
      wrapped.observers[wrapped.observers.length - 1]!.reset({ code: "permission_lost" });
    });
    await until(() => document.querySelector("[data-state='loading']") !== null, "the loading's surface");
    // The stale (filtered) rows stand no visibility over the gap (the UI's
    // empty stand); the read's refusal stands no note over the revoked
    // access.
    expect(document.querySelector("[data-slot='docblocks/database-grid']")).toBeNull();
    expect(block()!.textContent).not.toContain("Alice");
    expect(document.querySelector("[data-slot='docblocks/database-error']")).toBeNull();

    // The allowed response stands the fresh filtered page.
    release();
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid's revival");
    expect(block()!.textContent).toContain("Alice");
    expect(block()!.textContent).not.toContain("Bob");
  });

  it("the `permission_lost` reset over a forbidden re-snapshot stands the death (the retry re-reads, no resurrection)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const wrapped = wrapMemoryBridge(real, (call) => {
      // The re-snapshot's refusal stands the revocation (the bootstrap's
      // read stands).
      if (call >= 2) throw new BridgeError("forbidden", "The access to the table was revoked.");
    });
    const { result } = renderHook(() => useDatabaseTable(wrapped.bridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(2);

    act(() => {
      wrapped.observers[0]!.reset({ code: "permission_lost" });
    });
    // The re-snapshot's refusal stands the death over the discarded page.
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    expect(result.current.error).toBe("The access to the table was revoked.");
    expect(result.current.errorCode).toBe("forbidden");
    expect(result.current.rows).toEqual([]);
    expect(result.current.table).toBeNull();
    expect(result.current.nextCursor).toBeNull();
    expect(result.current.revisionOf(seeded.rowIds[0]!)).toBeUndefined();
    expect(wrapped.unsubs).toBeGreaterThanOrEqual(1);

    // The retry stands the re-read (the death's stand is not a permanent
    // lockout — the revocation stands the death over the fresh request too).
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    expect(result.current.rows).toEqual([]);
    expect(result.current.errorCode).toBe("forbidden");
  });

  it("the reset's discard stands over the same table's filter change (the loading's stand, no stale page)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    const wrapped = wrapMemoryBridge(real, async (call) => {
      // The re-snapshot's reads stand gated (the interval's stand).
      if (call >= 2) await gate;
    });
    const { result, rerender } = renderHook(
      ({ filter }: { filter?: DatabaseFilterPayload }) => useDatabaseTable(wrapped.bridge, seeded.tableId, filter),
      { initialProps: { filter: undefined } as { filter?: DatabaseFilterPayload } }
    );
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(2);

    // The access's revocation over the live stream: the page stands
    // discarded at once.
    act(() => {
      wrapped.observers[0]!.reset({ code: "permission_lost" });
    });
    expect(result.current.phase).toBe("loading");
    expect(result.current.rows).toEqual([]);

    // The same table's filter change over the gap (the identity's stand):
    // the loading's stand holds — the stale page stands no visibility (the
    // filter change's hold stands NOT the reset's discard).
    rerender({
      filter: {
        logic: "and" as const,
        conditions: [{ columnId: seeded.nameColumnId, op: "is", value: "Alice" }],
      },
    });
    expect(result.current.phase).toBe("loading");
    expect(result.current.rows).toEqual([]);

    // The allowed response stands the filtered page.
    release();
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows.map((row) => row.cells[seeded.nameColumnId])).toEqual(["Alice"]);
    expect(result.current.error).toBeNull();
  });
});
