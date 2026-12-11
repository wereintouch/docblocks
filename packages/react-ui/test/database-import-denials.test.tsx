// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ImportIssuesPage, ImportJob, ImportPreview, StagedImport } from "../src";
import {
  RUNNING,
  SUCCEEDED,
  TABLE,
  clickButton,
  deferred,
  renderWizard,
  wizardBridge,
} from "./database-import-wizard.helpers";

const STAGED: StagedImport = {
  sourceId: "private-source",
  defaults: { format: "xlsx", sheet: "ledger", range: { header: { kind: "auto" } } },
  sheets: [{ id: "ledger", name: "Private Ledger" }],
  limits: { maxFileBytes: 2048, maxExpandedBytes: 8192, maxRows: 200, maxColumns: 20, maxCells: 4000 },
};
const PREVIEW: ImportPreview = {
  previewId: "preview",
  sheet: { id: "ledger", name: "Private Ledger" },
  range: { kind: "grid", header: { kind: "noHeader", firstDataRow: 1 }, firstColumn: 1, lastColumn: 1, lastDataRow: 1 },
  columns: [{ sourceKey: "A", name: "Private column", type: "text", nullable: false, skip: false }],
  sample: [{ location: { kind: "grid", sheet: "ledger", row: 1 }, cells: { A: "Private cell" } }],
  totals: { dataRows: 1, createdRows: 1, skippedRows: 0, skippedCells: 0 },
  issues: [],
};
const FIRST_PAGE: ImportIssuesPage = {
  items: [
    {
      location: { kind: "grid", sheet: "Private issue sheet", row: 4 },
      disposition: "skipRow",
      reason: "invalid_text",
    },
  ],
  nextCursor: "opaque-next",
};
const DENIALS = ["not_found", "forbidden"] as const;
const DENIED_NOTICE = "Import is no longer available. Close the import to continue.";
const PRIVATE_FILE = "private-ledger.xlsx";
const PRIVATE_NAME = "Private draft name";
const RECENT_JOB = `${TABLE.name} · Import complete`;

function denial(code: (typeof DENIALS)[number] = "forbidden") {
  return { code, message: "Private adapter error" };
}

function chooseFile(name = PRIVATE_FILE) {
  fireEvent.change(screen.getByLabelText("Choose file"), { target: { files: [new File(["content"], name)] } });
}

async function openWizard() {
  await screen.findByRole("button", { name: "Import table" });
  await clickButton("Import table");
}

function expectStopped() {
  for (const text of [PRIVATE_FILE, "Private Ledger", "Private cell", "Private issue sheet", "Created rows"]) {
    expect(screen.queryByText(text, { exact: false })).toBeNull();
  }
  expect(screen.queryByDisplayValue(PRIVATE_NAME)).toBeNull();
  expect(screen.queryByLabelText("Choose file")).toBeNull();
  expect(screen.queryByLabelText("Sheet")).toBeNull();
  expect(screen.queryByLabelText("Name for A")).toBeNull();
  expect(screen.queryByRole("region", { name: "Recent imports" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Import report" })).toBeNull();
  for (const name of [
    "Check preview",
    "Create table",
    "Select table",
    "Cancel job",
    "Check job status",
    "Refresh list",
    "Back to imports",
  ]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(screen.getByRole("alert").textContent).toBe(DENIED_NOTICE);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DatabaseImportWizard access denials", () => {
  it.each(DENIALS)("discards the file and recent jobs without previewing after a stage %s", async (code) => {
    const { bridge, imports } = wizardBridge();
    const staged = deferred<StagedImport>();
    imports.listImports.mockResolvedValueOnce([SUCCEEDED]);
    imports.stageImport.mockReturnValueOnce(staged.promise);
    const { onSelect } = renderWizard(bridge);
    await openWizard();
    chooseFile();
    expect(screen.getByText(PRIVATE_FILE)).toBeTruthy();
    expect(screen.getByRole("button", { name: RECENT_JOB })).toBeTruthy();

    await act(async () => staged.reject(denial(code)));
    expectStopped();
    expect(imports.previewImport).not.toHaveBeenCalled();
    expect(imports.startImport).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();

    await clickButton("Close import");
    await openWizard();
    expect(screen.getByLabelText<HTMLInputElement>("Table name").value).toBe("");
    expect(screen.queryByText(PRIVATE_FILE)).toBeNull();
    expect(screen.queryByRole("region", { name: "Recent imports" })).toBeNull();
  });

  it.each(DENIALS)("discards the entire verified setup when its next preview returns %s", async (code) => {
    const { bridge, imports } = wizardBridge();
    imports.stageImport.mockResolvedValueOnce(STAGED);
    imports.previewImport.mockResolvedValueOnce(PREVIEW).mockRejectedValueOnce(denial(code));
    imports.listImports.mockResolvedValue([SUCCEEDED]);
    renderWizard(bridge);
    await openWizard();
    chooseFile();
    await screen.findByText("Private cell");
    fireEvent.change(screen.getByLabelText("Table name"), { target: { value: PRIVATE_NAME } });
    expect(screen.getByLabelText("Sheet")).toBeTruthy();
    expect(screen.getByLabelText("Name for A")).toBeTruthy();
    expect(screen.getByRole("button", { name: RECENT_JOB })).toBeTruthy();
    await clickButton("Check preview");

    expectStopped();
    expect(imports.stageImport).toHaveBeenCalledTimes(1);
    expect(imports.previewImport).toHaveBeenCalledTimes(2);
    expect(imports.startImport).not.toHaveBeenCalled();
  });

  it.each(DENIALS)("discards the report, selection, and recent jobs after an issue page returns %s", async (code) => {
    const { bridge, imports } = wizardBridge();
    const lateRecent = deferred<ImportJob[]>();
    imports.listImports.mockResolvedValueOnce([SUCCEEDED]).mockReturnValueOnce(lateRecent.promise);
    imports.getImport.mockResolvedValue(SUCCEEDED);
    imports.readImportIssues.mockResolvedValueOnce(FIRST_PAGE).mockRejectedValueOnce(denial(code));
    const { onSelect } = renderWizard(bridge);
    await openWizard();
    await clickButton(RECENT_JOB);
    await clickButton("Back to imports");
    await clickButton(RECENT_JOB);
    await clickButton("View issues");
    expect(screen.getByText("Sheet: Private issue sheet, row: 4")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select table" })).toBeTruthy();
    await clickButton("Next page");

    expectStopped();
    await act(async () => lateRecent.resolve([SUCCEEDED]));
    expectStopped();
    expect(imports.readImportIssues.mock.calls).toEqual([[SUCCEEDED.jobId], [SUCCEEDED.jobId, "opaque-next"]]);
    expect(imports.listImports).toHaveBeenCalledTimes(2);
    expect(imports.cancelImport).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("discards a private setup when the current recent-list read is denied", async () => {
    const { bridge, imports } = wizardBridge();
    const listed = deferred<ImportJob[]>();
    imports.listImports.mockReturnValueOnce(listed.promise);
    imports.stageImport.mockResolvedValueOnce(STAGED);
    imports.previewImport.mockResolvedValueOnce(PREVIEW);
    renderWizard(bridge);
    await openWizard();
    chooseFile();
    await screen.findByText("Private cell");
    await act(async () => listed.reject(denial()));
    expectStopped();
    expect(imports.listImports).toHaveBeenCalledTimes(1);
  });

  it("does not preview a stage that settles with a recent-list denial", async () => {
    const { bridge, imports } = wizardBridge();
    const listed = deferred<ImportJob[]>();
    const staged = deferred<StagedImport>();
    imports.listImports.mockReturnValueOnce(listed.promise);
    imports.stageImport.mockReturnValueOnce(staged.promise);
    imports.previewImport.mockResolvedValueOnce(PREVIEW);
    renderWizard(bridge);
    await openWizard();
    chooseFile();
    await act(async () => {
      listed.reject(denial());
      staged.resolve(STAGED);
    });
    expectStopped();
    expect(imports.previewImport).not.toHaveBeenCalled();
  });

  it("discards a report when the current recent-list read is denied", async () => {
    const { bridge, imports } = wizardBridge();
    const listed = deferred<ImportJob[]>();
    imports.listImports.mockResolvedValueOnce([SUCCEEDED]).mockReturnValueOnce(listed.promise);
    imports.getImport.mockResolvedValue(SUCCEEDED);
    renderWizard(bridge);
    await openWizard();
    await clickButton(RECENT_JOB);
    await clickButton("Back to imports");
    await clickButton(RECENT_JOB);
    expect(screen.getByRole("button", { name: "Select table" })).toBeTruthy();
    await act(async () => listed.reject(denial("not_found")));
    expectStopped();
    expect(imports.listImports).toHaveBeenCalledTimes(2);
  });

  it("discards a running report and stops polling after the current status read is denied", async () => {
    vi.useFakeTimers();
    const { bridge, imports } = wizardBridge();
    imports.listImports.mockResolvedValue([RUNNING]);
    imports.getImport.mockResolvedValueOnce(RUNNING).mockRejectedValueOnce(denial());
    await act(async () => renderWizard(bridge));
    await clickButton("Import table");
    await clickButton("inventory-import · Importing");
    expect(screen.getByRole("progressbar", { name: "Import progress" })).toBeTruthy();
    await act(async () => vi.runOnlyPendingTimersAsync());
    expectStopped();
    await act(async () => vi.runOnlyPendingTimersAsync());
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    expect(imports.cancelImport).not.toHaveBeenCalled();
  });

  it("ignores a denied preview from a superseded file and a denied list from a closed session", async () => {
    const { bridge, imports } = wizardBridge();
    const oldList = deferred<ImportJob[]>();
    const oldPreview = deferred<ImportPreview>();
    imports.listImports.mockReturnValueOnce(oldList.promise);
    imports.stageImport.mockResolvedValue(STAGED);
    imports.previewImport.mockReturnValueOnce(oldPreview.promise).mockResolvedValue(PREVIEW);
    renderWizard(bridge);
    await openWizard();
    await act(async () => chooseFile("older.xlsx"));
    expect(imports.previewImport).toHaveBeenCalledTimes(1);
    chooseFile();
    await screen.findByText("Private cell");
    await act(async () => oldPreview.reject(denial()));
    expect(screen.getByText("Private cell")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    await clickButton("Close import");
    await openWizard();
    chooseFile();
    await screen.findByText("Private cell");
    await act(async () => oldList.reject(denial()));
    expect(screen.getByText("Private cell")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores issue and status denials from an abandoned report after reopening the same job", async () => {
    vi.useFakeTimers();
    const { bridge, imports } = wizardBridge();
    const oldPage = deferred<ImportIssuesPage>();
    const oldStatus = deferred<ImportJob>();
    const withIssues = { ...RUNNING, totals: { ...RUNNING.totals, skippedCells: 1 } };
    imports.listImports.mockResolvedValue([withIssues]);
    imports.getImport
      .mockResolvedValueOnce(withIssues)
      .mockReturnValueOnce(oldStatus.promise)
      .mockResolvedValueOnce(SUCCEEDED);
    imports.readImportIssues.mockReturnValueOnce(oldPage.promise);
    const { onSelect } = await act(async () => renderWizard(bridge));
    await clickButton("Import table");
    await clickButton("inventory-import · Importing");
    await clickButton("View issues");
    await act(async () => vi.runOnlyPendingTimersAsync());
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    await clickButton("Back to imports");
    await clickButton("inventory-import · Importing");
    await act(async () => {
      oldPage.reject(denial());
      oldStatus.reject(denial("not_found"));
    });
    expect(screen.getByRole("region", { name: "Import report" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await clickButton("Select table");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(TABLE);
  });
});
