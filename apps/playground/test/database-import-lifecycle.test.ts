import type { ImportJobsExtension } from "docblocks-react-ui";
import { expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import type { MemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const FILE = '[{"tag":"One"},{"tag":"Two"}]';

async function open(memory: MemoryDatabaseBridge, ownerId = "owner") {
  return withFormulaProjection(memory, true, { ownerId, canImport: true }).openProjection!(OFFER);
}

async function prepare(imports: ImportJobsExtension, jobId = "job", text = FILE, type: "enum" | "integer" = "enum") {
  const source = await imports.stageImport(new File([text], "data.json"), `upload-${jobId}`);
  const preview = await imports.previewImport(source.sourceId, {
    format: "json",
    overrides: [{ sourceKey: "tag", type }],
  });
  return { source, preview, input: { jobId, previewId: preview.previewId, name: "Imported" } };
}

async function terminal(imports: ImportJobsExtension, jobId: string) {
  await vi.waitFor(async () => {
    expect(["succeeded", "failed", "cancelled"]).toContain((await imports.getImport(jobId)).state);
  });
  return imports.getImport(jobId);
}

it("keeps paged issues private to their owner and job", async () => {
  const memory = createMemoryDatabaseBridge();
  const imports = (await open(memory)).extensions!.imports!;
  const text = JSON.stringify(Array.from({ length: 205 }, () => ({ tag: "invalid" })));
  const a = await prepare(imports, "a", text, "integer");
  const b = await prepare(imports, "b", text, "integer");
  await imports.startImport(a.input, ctx());
  await imports.startImport(b.input, ctx());
  const first = await imports.readImportIssues("a");
  expect(first.items).toHaveLength(100);
  expect(first.nextCursor).toBeTruthy();
  const second = await imports.readImportIssues("a", first.nextCursor!);
  expect(second.items).toHaveLength(100);
  expect((await imports.readImportIssues("a", second.nextCursor!)).items).toHaveLength(5);
  expect((await imports.readImportIssues("a", first.nextCursor!)).items).toEqual(second.items);
  await expect(imports.readImportIssues("b", first.nextCursor!)).rejects.toMatchObject({ code: "not_found" });
  const foreign = (await open(memory, "foreign")).extensions!.imports!;
  await expect(foreign.readImportIssues("a", first.nextCursor!)).rejects.toMatchObject({ code: "not_found" });
});

it("cancels a queued job before any publication", async () => {
  const onCommit = vi.fn();
  const memory = createMemoryDatabaseBridge({ onCommit });
  const imports = (await open(memory)).extensions!.imports!;
  const { input } = await prepare(imports);
  expect((await imports.startImport(input, ctx())).state).toBe("queued");
  expect((await imports.cancelImport(input.jobId, ctx())).state).toBe("cancelled");
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
  expect((await imports.getImport(input.jobId)).state).toBe("cancelled");
  expect(memory.captureSnapshot().tables).toEqual([]);
  expect(onCommit).not.toHaveBeenCalled();
});

it("publishes enum catalog and rows atomically and restores them", async () => {
  let release!: () => void;
  let reached!: () => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const checkpoint = new Promise<void>((resolve) => (reached = resolve));
  const onCommit = vi.fn();
  const memory = createMemoryDatabaseBridge({
    onCommit,
    importCheckpoint: async () => {
      reached();
      await blocked;
    },
  });
  const bridge = await open(memory);
  const imports = bridge.extensions!.imports!;
  const { input } = await prepare(imports);
  await imports.startImport(input, ctx());
  await checkpoint;
  expect(memory.captureSnapshot().tables).toEqual([]);
  expect(await bridge.listTables()).toEqual([]);
  release();
  const job = await terminal(imports, input.jobId);
  expect(job.state).toBe("succeeded");
  if (job.state !== "succeeded") throw new Error("Import did not succeed");
  expect(onCommit).toHaveBeenCalledTimes(1);
  expect(await bridge.listTables()).toEqual([job.tableRef]);
  expect(memory.captureSnapshot().tables).toHaveLength(2);
  const table = await bridge.snapshotTable(job.tableRef.id, {});
  const reference = table.columns[0]!.reference!;
  expect(reference.kind).toBe("enum");
  const catalog = await bridge.snapshotTable(reference.tableId!, {});
  expect(catalog.page.rows.map((row) => row.cells[reference.displayColumnId!])).toEqual(["One", "Two"]);
  expect(table.page.rows.map((row) => row.cells[table.columns[0]!.id])).toEqual(catalog.page.rows.map((row) => row.id));
  const restored = await open(createMemoryDatabaseBridge({ snapshot: memory.captureSnapshot() }));
  expect(await restored.listTables()).toEqual([job.tableRef]);
  expect((await restored.snapshotTable(job.tableRef.id, {})).page.rows).toEqual(table.page.rows);
  expect((await restored.snapshotTable(reference.tableId!, {})).page.rows).toEqual(catalog.page.rows);
});

it.each(["failure", "cancellation"])("leaves no hidden catalog after %s before commit", async (mode) => {
  let release!: () => void;
  let reached!: () => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const checkpoint = new Promise<void>((resolve) => (reached = resolve));
  const onCommit = vi.fn();
  const memory = createMemoryDatabaseBridge({
    onCommit,
    importCheckpoint: async () => {
      reached();
      await blocked;
      if (mode === "failure") throw new Error("checkpoint failed");
    },
  });
  const imports = (await open(memory)).extensions!.imports!;
  const { input } = await prepare(imports);
  await imports.startImport(input, ctx());
  await checkpoint;
  if (mode === "cancellation") await imports.cancelImport(input.jobId, ctx());
  release();
  expect((await terminal(imports, input.jobId)).state).toBe(mode === "failure" ? "failed" : "cancelled");
  expect(memory.captureSnapshot().tables).toEqual([]);
  expect(onCommit).not.toHaveBeenCalled();
});

it("does not leave a partial table when concurrent imports allocate the same name", async () => {
  let release!: () => void;
  let reached!: () => void;
  let count = 0;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const both = new Promise<void>((resolve) => (reached = resolve));
  const memory = createMemoryDatabaseBridge({
    importCheckpoint: async () => {
      if (++count === 2) reached();
      await blocked;
    },
  });
  const bridge = await open(memory);
  const imports = bridge.extensions!.imports!;
  const a = await prepare(imports, "a");
  const b = await prepare(imports, "b");
  await imports.startImport(a.input, ctx());
  await imports.startImport(b.input, ctx());
  await both;
  release();
  const jobs = await Promise.all([terminal(imports, "a"), terminal(imports, "b")]);
  expect(jobs.map((job) => job.state)).toEqual(["succeeded", "succeeded"]);
  expect(await bridge.listTables()).toHaveLength(2);
  expect(memory.captureSnapshot().tables).toHaveLength(4);
});

it("keeps a successful job when the commit observer throws", async () => {
  const onCommit = vi.fn(() => {
    throw new Error("observer failed");
  });
  const memory = createMemoryDatabaseBridge({ onCommit });
  const bridge = await open(memory);
  const imports = bridge.extensions!.imports!;
  const { input } = await prepare(imports);
  await imports.startImport(input, ctx());
  const job = await terminal(imports, input.jobId);
  expect(job.state).toBe("succeeded");
  expect(onCommit).toHaveBeenCalledTimes(1);
  expect(await bridge.listTables()).toHaveLength(1);
  expect(memory.captureSnapshot().tables).toHaveLength(2);
});

it("expires unused previews but permits retry of an accepted job", async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const memory = createMemoryDatabaseBridge();
    const imports = (await open(memory)).extensions!.imports!;
    const a = await prepare(imports, "accepted");
    const b = await prepare(imports, "expired");
    const operation = ctx();
    await imports.startImport(a.input, operation);
    clock.mockReturnValue(now + 600001);
    await expect(imports.startImport(b.input, ctx())).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "preview_expired" },
    });
    expect((await imports.startImport(a.input, operation)).jobId).toBe("accepted");
    expect((await terminal(imports, "accepted")).state).toBe("succeeded");
  } finally {
    clock.mockRestore();
  }
});

it("replays a lost stage reply and rejects changed bytes under the same request", async () => {
  const imports = (await open(createMemoryDatabaseBridge())).extensions!.imports!;
  const first = await imports.stageImport(new File([FILE], "data.json"), "upload");
  expect(await imports.stageImport(new File([FILE], "renamed.json"), "upload")).toEqual(first);
  await expect(imports.stageImport(new File(["[]"], "data.json"), "upload")).rejects.toMatchObject({
    code: "idempotency_conflict",
  });
  expect((await imports.previewImport(first.sourceId, first.defaults)).totals.dataRows).toBe(2);
});

it("binds operation identity to job and job identity to its request", async () => {
  const imports = (await open(createMemoryDatabaseBridge())).extensions!.imports!;
  const a = await prepare(imports, "a");
  const b = await prepare(imports, "b");
  const operation = ctx();
  const queued = await imports.startImport(a.input, operation);
  expect(await imports.startImport(a.input, operation)).toEqual(queued);
  expect(await imports.startImport(a.input, ctx())).toEqual(queued);
  await expect(imports.startImport(b.input, operation)).rejects.toMatchObject({ code: "idempotency_conflict" });
  await expect(imports.startImport({ ...a.input, previewId: b.input.previewId }, ctx())).rejects.toMatchObject({
    code: "idempotency_conflict",
  });
  expect((await imports.listImports()).map((job) => job.jobId)).toEqual(["a"]);
});
