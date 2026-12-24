import { expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";
import { EXACT } from "./database-exact-helpers";

async function open() {
  const memory = createMemoryDatabaseBridge();
  const handle = await withFormulaProjection(memory, true).openProjection!(EXACT);
  return handle.extensions!.imports!;
}
const file = new File(['[{"v":1,"n":9007199254740993},{"v":{"a":2},"n":0}]'], "data.json");

it("distinguishes original JSON numbers from exact scalar text", async () => {
  const imports = await open();
  const source = await imports.stageImport(file, "file");
  const preview = await imports.previewImport(source.sourceId, source.defaults);
  expect(preview.sample.map((row) => row.cells)).toEqual([
    { v: 1, n: "9007199254740993" },
    { v: { a: 2 }, n: "0" },
  ]);
  const explicit = await imports.previewImport(source.sourceId, {
    format: "json",
    overrides: [{ sourceKey: "n", type: "json" }],
  });
  expect(explicit.sample[1]!.cells.n).toBe(0);
});

it("expires idle uploads and old preview plans without recreating an accepted job", async () => {
  vi.useFakeTimers();
  try {
    const imports = await open();
    const source = await imports.stageImport(file, "file");
    const preview = await imports.previewImport(source.sourceId, source.defaults);
    const input = { previewId: preview.previewId, jobId: "accepted", name: "Original" };
    const op = ctx();
    await imports.startImport(input, op);
    await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
    await expect(imports.previewImport(source.sourceId, source.defaults)).rejects.toMatchObject({ code: "not_found" });
    expect((await imports.startImport(input, op)).state).toBe("succeeded");
    expect((await imports.stageImport(file, "file")).sourceId).not.toBe(source.sourceId);
  } finally {
    vi.useRealTimers();
  }
});

it("expires completed results on access when timers have not run", async () => {
  vi.useFakeTimers();
  try {
    const imports = await open();
    const source = await imports.stageImport(file, "file");
    const preview = await imports.previewImport(source.sourceId, source.defaults);
    const input = { previewId: preview.previewId, jobId: "completed", name: "Completed" };
    const operation = ctx();
    await imports.startImport(input, operation);
    for (const jobId of ["get", "issues", "cancel", "list"]) {
      await imports.startImport({ ...input, jobId }, ctx());
    }
    await vi.advanceTimersByTimeAsync(100);
    expect((await imports.getImport(input.jobId)).state).toBe("succeeded");
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    await expect(imports.getImport("get")).rejects.toMatchObject({ code: "not_found" });
    await expect(imports.readImportIssues("issues")).rejects.toMatchObject({ code: "not_found" });
    await expect(imports.cancelImport("cancel", ctx())).rejects.toMatchObject({ code: "not_found" });
    await expect(imports.startImport(input, operation)).rejects.toMatchObject({ code: "idempotency_expired" });
    expect(await imports.listImports()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps job identity after result eviction", async () => {
  vi.useFakeTimers();
  try {
    const imports = await open();
    const source = await imports.stageImport(file, "file");
    const preview = await imports.previewImport(source.sourceId, source.defaults);
    const first = { previewId: preview.previewId, jobId: "first", name: "First" };
    const operation = ctx();
    await imports.startImport(first, operation);
    for (let i = 0; i < 12; i++) await imports.startImport({ ...first, jobId: `job-${i}` }, ctx());
    await vi.advanceTimersByTimeAsync(100);
    await expect(imports.getImport(first.jobId)).rejects.toMatchObject({ code: "not_found" });
    await expect(imports.startImport(first, operation)).rejects.toMatchObject({ code: "idempotency_expired" });
  } finally {
    vi.useRealTimers();
  }
});

it("rechecks the owner's grant on the original handle before publication", async () => {
  let granted = true;
  const memory = createMemoryDatabaseBridge({
    importCheckpoint: async () => {
      granted = false;
    },
    importAllowed: () => granted,
  });
  const imports = (await withFormulaProjection(memory, true).openProjection!(EXACT)).extensions!.imports!;
  const source = await imports.stageImport(file, "file");
  const { previewId } = await imports.previewImport(source.sourceId, source.defaults);
  await imports.startImport({ previewId, name: "Private", jobId: "private" }, ctx());
  await vi.waitFor(() => expect(granted).toBe(false));
  await expect(imports.getImport("private")).rejects.toMatchObject({ code: "forbidden" });
  granted = true;
  expect((await imports.getImport("private")).state).toBe("failed");
  expect(memory.captureSnapshot().tables).toEqual([]);
});
