// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { ImportJobsExtension, ImportPreview, ImportSettings, StagedImport } from "../src/database/bridge";
import { ImportSetup } from "../src/database/import-wizard/setup";
import { createDocblocksI18nInstance } from "../src/i18n";
import catalog from "../src/i18n/locales/en/database-import-setup.json";

const CSV: ImportSettings = { format: "csv", encoding: "utf-8", range: { header: { kind: "auto" } } };
const SHEETS = [
  { id: "stock", name: "Inventory" },
  { id: "archive", name: "Archive" },
];
const DECIMAL = "9223372036854775807.1234567890987654321";
const PREVIEW: ImportPreview = {
  previewId: "initial",
  sheet: null,
  range: {
    kind: "grid",
    header: { kind: "header", firstRow: 3, lastRow: 3 },
    firstColumn: 3,
    lastColumn: 5,
    lastDataRow: 7,
  },
  columns: [
    { sourceKey: "C", name: "Value", type: "numeric", nullable: false, skip: false },
    { sourceKey: "D", name: "Value", type: "text", nullable: true, skip: false },
    { sourceKey: "E", name: "Comment", type: "text", nullable: true, skip: false },
  ],
  sample: [{ location: { kind: "grid", sheet: "stock", row: 4 }, cells: { C: DECIMAL, E: null } }],
  totals: { dataRows: 4, createdRows: 3, skippedRows: 1, skippedCells: 2 },
  issues: [
    { location: { kind: "grid", sheet: "stock", row: 4, field: "E" }, disposition: "skipCell", reason: "invalid_text" },
    { location: { kind: "grid", sheet: "stock", row: 5 }, disposition: "skipRow", reason: "missing_value" },
  ],
};

function stage(defaults = CSV, sourceId = "source"): StagedImport {
  return {
    sourceId,
    defaults,
    sheets: defaults.format === "xlsx" ? SHEETS : [],
    limits: { maxFileBytes: 2048, maxExpandedBytes: 8192, maxRows: 200, maxColumns: 20, maxCells: 4000 },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function mount(staged = stage(), preview = PREVIEW) {
  const imports = {
    stageImport: vi.fn<ImportJobsExtension["stageImport"]>().mockResolvedValue(staged),
    previewImport: vi.fn<ImportJobsExtension["previewImport"]>().mockResolvedValue(preview),
    startImport: vi.fn<ImportJobsExtension["startImport"]>(),
    getImport: vi.fn<ImportJobsExtension["getImport"]>(),
    listImports: vi.fn<ImportJobsExtension["listImports"]>(),
    cancelImport: vi.fn<ImportJobsExtension["cancelImport"]>(),
    readImportIssues: vi.fn<ImportJobsExtension["readImportIssues"]>(),
  } satisfies ImportJobsExtension;
  const onStart = vi.fn();
  const onAccessDenied = vi.fn<() => void>();
  const isCurrent = () => true;
  const i18n = createDocblocksI18nInstance("en");
  i18n.addResourceBundle("en", "databaseImportSetup", catalog);
  const { unmount } = render(
    <I18nextProvider i18n={i18n}>
      <ImportSetup imports={imports} onStart={onStart} isCurrent={isCurrent} onAccessDenied={onAccessDenied} />
    </I18nextProvider>
  );
  const expectNoJobs = () => {
    for (const call of [
      imports.startImport,
      imports.getImport,
      imports.listImports,
      imports.cancelImport,
      imports.readImportIssues,
    ]) {
      expect(call).not.toHaveBeenCalled();
    }
  };
  return { imports, onStart, unmount, expectNoJobs };
}

function choose(name: string) {
  const file = new File(["adapter owns parsing"], name);
  fireEvent.change(screen.getByLabelText("Choose file"), { target: { files: [file] } });
  return file;
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function createButton() {
  return screen.getByRole<HTMLButtonElement>("button", { name: "Create table" });
}

function checkPreview() {
  fireEvent.click(screen.getByRole("button", { name: "Check preview" }));
}

async function seePreview() {
  await screen.findByText("Full-range totals");
}

afterEach(cleanup);

describe("database import setup", () => {
  it("stages the unchanged file and shows the verified XLSX range, exact sample, and full-range diagnostics", async () => {
    const defaults: ImportSettings = { format: "xlsx", sheet: "stock", range: { header: { kind: "auto" } } };
    const { imports, expectNoJobs } = mount(stage(defaults), { ...PREVIEW, sheet: SHEETS[0]! });
    const file = choose("records.xlsx");
    await seePreview();
    expect(imports.stageImport).toHaveBeenCalledWith(file, expect.stringMatching(/^[\da-f-]{36}$/));
    expect(imports.previewImport).toHaveBeenCalledExactlyOnceWith("source", defaults);
    expect(screen.getByText("Columns 3–5")).toBeTruthy();
    expect(screen.getByText("Header rows 3–3")).toBeTruthy();
    expect(screen.getByText("Data rows 4–7")).toBeTruthy();
    const sample = within(screen.getByRole("table", { name: "Sample rows" }));
    expect(sample.getByRole("cell", { name: DECIMAL })).toBeTruthy();
    expect(sample.getByRole("cell", { name: "Missing" })).toBeTruthy();
    expect(sample.getByRole("cell", { name: "Null" })).toBeTruthy();
    expect(screen.getByText("Inventory, row 4, field E — Skip cell: invalid_text")).toBeTruthy();
    expect(screen.getByText("Inventory, row 5 — Skip row: missing_value")).toBeTruthy();
    expect(screen.getByText("Data rows").nextElementSibling?.textContent).toBe("4");
    expect(screen.getByText("Rows to create").nextElementSibling?.textContent).toBe("3");
    expect(screen.getByText("Rows to skip").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("Cells to skip in retained rows").nextElementSibling?.textContent).toBe("2");

    change("Name for C", "Only on Inventory");
    change("Sheet", "archive");
    change("Header", "header");
    change("First header row", "2");
    change("Last header row", "3");
    expect(createButton().disabled).toBe(true);
    imports.previewImport.mockResolvedValueOnce({ ...PREVIEW, sheet: SHEETS[1]! });
    checkPreview();
    await seePreview();
    expect(imports.previewImport).toHaveBeenLastCalledWith("source", {
      format: "xlsx",
      sheet: "archive",
      range: { header: { kind: "header", firstRow: 2, lastRow: 3 } },
    });
    expectNoJobs();
  });

  it("rechecks edits by source key before dispatching one start", async () => {
    const { imports, onStart, expectNoJobs } = mount();
    choose("records.csv");
    await seePreview();
    change("Encoding", "windows-1251");
    change("Delimiter", ";");
    change("Time zone", "Europe/Paris");
    change("Date format", "yyyy-MM-dd");
    change("Header", "noHeader");
    change("First data row", "4");
    change("Last data row", "2");
    change("First column", "3");
    change("Last column", "5");
    expect(createButton().disabled).toBe(true);
    checkPreview();
    expect(imports.previewImport).toHaveBeenCalledTimes(1);
    change("Last data row", "7");
    change("Name for D", "Label");
    change("Type for C", "integer");
    fireEvent.click(screen.getByRole("checkbox", { name: "Skip E" }));
    imports.previewImport.mockResolvedValueOnce({ ...PREVIEW, previewId: "updated" });
    checkPreview();
    await seePreview();
    expect(imports.previewImport).toHaveBeenLastCalledWith("source", {
      format: "csv",
      encoding: "windows-1251",
      delimiter: ";",
      timezone: "Europe/Paris",
      dateFormat: "yyyy-MM-dd",
      range: { header: { kind: "noHeader", firstDataRow: 4 }, firstColumn: 3, lastColumn: 5, lastDataRow: 7 },
      overrides: expect.arrayContaining([
        { sourceKey: "D", name: "Label" },
        { sourceKey: "C", type: "integer" },
        { sourceKey: "E", skip: true },
      ]),
    });
    change("Table name", " Draft table ");
    const create = createButton();
    act(() => {
      create.click();
      create.click();
    });
    expect(onStart).toHaveBeenCalledExactlyOnceWith("updated", "Draft table");
    expectNoJobs();
  });

  it("ignores an older preview and requires a fresh check after a failed refresh", async () => {
    const { imports, onStart, expectNoJobs } = mount();
    choose("records.csv");
    await seePreview();
    const older = deferred<ImportPreview>();
    const newer = deferred<ImportPreview>();
    imports.previewImport.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    change("Delimiter", ";");
    checkPreview();
    change("Delimiter", "");
    checkPreview();
    expect(imports.previewImport.mock.lastCall?.[1]).toEqual(CSV);
    await act(() => newer.resolve({ ...PREVIEW, previewId: "newest", totals: { ...PREVIEW.totals, dataRows: 12 } }));
    await act(() => older.resolve(PREVIEW));
    expect(screen.getByText("Data rows").nextElementSibling?.textContent).toBe("12");
    imports.previewImport.mockRejectedValueOnce(new BridgeError("conflict", "Preview expired."));
    checkPreview();
    await screen.findByRole("alert");
    expect(createButton().disabled).toBe(true);
    expect(screen.queryByText("Full-range totals")).toBeNull();
    fireEvent.click(createButton());
    expect(onStart).not.toHaveBeenCalled();
    imports.previewImport.mockResolvedValueOnce({ ...PREVIEW, previewId: "refreshed" });
    checkPreview();
    await seePreview();
    expect(createButton().disabled).toBe(false);
    expectNoJobs();
  });

  it("recovers from a rejected upload only after choosing a file again and shows JSON coordinates", async () => {
    const { imports, onStart, expectNoJobs } = mount(stage({ format: "json" }), {
      ...PREVIEW,
      range: { kind: "json", firstIndex: 0, lastIndex: 6 },
      sample: [{ location: { kind: "json", index: 0 }, cells: { C: { count: 8 } } }],
      issues: [{ location: { kind: "json", index: 6, key: "note" }, reason: "invalid_text", disposition: "skipCell" }],
    });
    imports.stageImport.mockRejectedValueOnce(new BridgeError("payload_too_large", "The file is too large."));
    choose("records.json");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The file is too large.");
    expect(createButton().disabled).toBe(true);
    expect(imports.previewImport).not.toHaveBeenCalled();
    choose("records.json");
    await seePreview();
    expect(screen.queryByLabelText("Header")).toBeNull();
    expect(screen.getByText("JSON indices 0–6 (zero-based)")).toBeTruthy();
    expect(screen.getByText("JSON index 6, key note — Skip cell: invalid_text")).toBeTruthy();
    expect(screen.getByRole("cell", { name: '{"count":8}' })).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();
    expectNoJobs();
  });

  it("does not preview superseded uploads or continue the stage/preview chain after unmount", async () => {
    const { imports, unmount, expectNoJobs } = mount();
    const superseded = deferred<StagedImport>();
    const closing = deferred<StagedImport>();
    imports.stageImport
      .mockReturnValueOnce(superseded.promise)
      .mockResolvedValueOnce(stage(CSV, "current"))
      .mockReturnValueOnce(closing.promise);
    choose("older.xlsx");
    choose("current.csv");
    await seePreview();
    await act(() => superseded.resolve(stage(CSV, "superseded")));
    expect(imports.previewImport).toHaveBeenCalledExactlyOnceWith("current", CSV);
    choose("closing.csv");
    unmount();
    await act(() => closing.resolve(stage(CSV, "closed")));
    expect(imports.previewImport).toHaveBeenCalledExactlyOnceWith("current", CSV);
    expect(new Set(imports.stageImport.mock.calls.map(([, requestId]) => requestId)).size).toBe(3);
    expectNoJobs();
  });
});
