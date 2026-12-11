// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ImportIssue, ImportIssuesPage, ImportJob, ImportJobsExtension, TableRef } from "../src/database/bridge";
import { ImportJobReport } from "../src/database/import-wizard/report";
import { createDocblocksI18nInstance } from "../src/i18n/instance";
import reportEn from "../src/i18n/locales/en/database-import-report.json";
import reportRu from "../src/i18n/locales/ru/database-import-report.json";

const TABLE: TableRef = { id: "table", name: "Inventory", revision: "rev-1" };
const RUNNING = {
  jobId: "job-1",
  state: "running",
  processed: 2,
  total: 3,
  totals: { createdRows: 1, skippedRows: 2, skippedCells: 1 },
} satisfies ImportJob;
const SUCCEEDED = { ...RUNNING, state: "succeeded", processed: 3, tableRef: TABLE } satisfies ImportJob;
const GRID_ISSUE = {
  location: { kind: "grid", sheet: "Items", row: 4, field: "F" },
  reason: "invalid_boolean",
  disposition: "skipRow",
} satisfies ImportIssue;
const JSON_ISSUE = {
  location: { kind: "json", index: 0, key: "active" },
  reason: "missing_formula_cache",
  disposition: "skipCell",
} satisfies ImportIssue;
const FIRST_PAGE = { items: [GRID_ISSUE], nextCursor: "opaque-next" } satisfies ImportIssuesPage;
const LAST_PAGE = { items: [JSON_ISSUE], nextCursor: null } satisfies ImportIssuesPage;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fixture(locale: "en" | "ru" = "en") {
  const readImportIssues = vi.fn<ImportJobsExtension["readImportIssues"]>();
  const imports: ImportJobsExtension = {
    stageImport: vi.fn(),
    previewImport: vi.fn(),
    startImport: vi.fn(),
    getImport: vi.fn(),
    listImports: vi.fn(),
    cancelImport: vi.fn(),
    readImportIssues,
  };
  const onSelect = vi.fn<(table: TableRef) => void | Promise<void>>();
  const i18n = createDocblocksI18nInstance(locale);
  i18n.addResourceBundle("en", "databaseImportReport", reportEn);
  i18n.addResourceBundle("ru", "databaseImportReport", reportRu);
  const view = (job: ImportJob, session = imports) => (
    <I18nextProvider i18n={i18n}>
      <ImportJobReport imports={session} job={job} onSelect={onSelect} />
    </I18nextProvider>
  );
  return { imports, readImportIssues, onSelect, view };
}

afterEach(cleanup);

describe("ImportJobReport", () => {
  it("shows progress and separate totals without selecting on background completion", () => {
    const { imports, onSelect, readImportIssues, view } = fixture();
    const { rerender } = render(view(RUNNING));
    expect(screen.getByText("Importing")).toBeTruthy();
    expect(screen.getByText("2 of 3 rows processed")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Import progress" }).getAttribute("value")).toBe("2");
    expect(screen.getByText("Skipped rows").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Skipped cells").nextElementSibling?.textContent).toBe("1");
    expect(screen.queryByRole("button", { name: "Select table" })).toBeNull();

    rerender(view(SUCCEEDED));
    expect(screen.getByText("Import complete")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select table" })).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    expect(readImportIssues).not.toHaveBeenCalled();
    expect(imports.getImport).not.toHaveBeenCalled();
    expect(imports.cancelImport).not.toHaveBeenCalled();
  });

  it("shows a failed job's safe message and counts without exposing error metadata", () => {
    const { view } = fixture();
    render(
      view({
        ...RUNNING,
        state: "failed",
        error: {
          code: "validation",
          message: "The import source is invalid.",
          path: "private/path",
          details: { reason: "private-details" },
        },
      })
    );
    expect(screen.getByText("Import failed")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("The import source is invalid.");
    expect(screen.getByText("Skipped rows").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Skipped cells").nextElementSibling?.textContent).toBe("1");
    expect(screen.queryByRole("button", { name: "Select table" })).toBeNull();
  });

  it("requests each issue page only on demand and shows source coordinates and distinct dispositions", async () => {
    const { readImportIssues, view } = fixture();
    readImportIssues
      .mockResolvedValueOnce(FIRST_PAGE)
      .mockResolvedValueOnce(LAST_PAGE)
      .mockResolvedValueOnce(FIRST_PAGE);
    render(view(SUCCEEDED));
    expect(readImportIssues).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    expect(await screen.findByText("Sheet: Items, row: 4, field: F")).toBeTruthy();
    expect(screen.getByText("Row skipped")).toBeTruthy();
    expect(readImportIssues.mock.calls).toEqual([["job-1"]]);

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("JSON index: 0, key: active")).toBeTruthy();
    expect(screen.getByText("Cell skipped")).toBeTruthy();
    expect(screen.queryByText("Row skipped")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next page" }).disabled).toBe(true);
    expect(readImportIssues.mock.calls).toEqual([["job-1"], ["job-1", "opaque-next"]]);

    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(await screen.findByText("Row skipped")).toBeTruthy();
    expect(readImportIssues).toHaveBeenLastCalledWith("job-1");
  });

  it("drops an in-flight page when the active job changes, even when returning to the first job", async () => {
    const { readImportIssues, view } = fixture();
    const old = deferred<ImportIssuesPage>();
    readImportIssues.mockReturnValueOnce(old.promise).mockResolvedValueOnce(LAST_PAGE);
    const { rerender } = render(view(SUCCEEDED));
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    rerender(view({ ...SUCCEEDED, jobId: "job-2" }));
    rerender(view(SUCCEEDED));
    expect(readImportIssues).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    expect(await screen.findByText("Cell skipped")).toBeTruthy();
    await act(async () => old.resolve(FIRST_PAGE));
    expect(screen.queryByText("Row skipped")).toBeNull();
    expect(screen.getByText("Cell skipped")).toBeTruthy();
  });

  it("clears loaded pages and ignores late replies when the import handle changes", async () => {
    const { imports, readImportIssues, view } = fixture();
    const old = deferred<ImportIssuesPage>();
    const newReader = vi.fn<ImportJobsExtension["readImportIssues"]>().mockResolvedValue(LAST_PAGE);
    readImportIssues.mockResolvedValueOnce(FIRST_PAGE).mockReturnValueOnce(old.promise);
    const { rerender } = render(view(SUCCEEDED));
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    await screen.findByText("Row skipped");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    rerender(view(SUCCEEDED, { ...imports, readImportIssues: newReader }));
    expect(screen.queryByText("Row skipped")).toBeNull();
    expect(newReader).not.toHaveBeenCalled();
    await act(async () => old.resolve(FIRST_PAGE));
    expect(screen.queryByText("Row skipped")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    expect(await screen.findByText("Cell skipped")).toBeTruthy();
    expect(newReader.mock.calls).toEqual([["job-1"]]);
  });

  it("removes previously loaded private issues on access denial and does not retry automatically", async () => {
    const { readImportIssues, view } = fixture();
    readImportIssues
      .mockResolvedValueOnce(FIRST_PAGE)
      .mockRejectedValueOnce({ code: "not_found", message: "private details" });
    render(view(SUCCEEDED));
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    await screen.findByText("Row skipped");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Import issues are no longer available.");
    expect(screen.queryByText("Row skipped")).toBeNull();
    expect(readImportIssues).toHaveBeenCalledTimes(2);
  });

  it("restarts an expired issue cursor only after another explicit request", async () => {
    const { readImportIssues, view } = fixture();
    readImportIssues.mockResolvedValueOnce(FIRST_PAGE).mockRejectedValueOnce({ code: "cursor_expired" });
    readImportIssues.mockResolvedValueOnce(LAST_PAGE);
    render(view(SUCCEEDED));
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    await screen.findByText("Row skipped");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This page has expired.");
    expect(screen.queryByText("Row skipped")).toBeNull();
    expect(readImportIssues).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "View issues" }));
    expect(await screen.findByText("Cell skipped")).toBeTruthy();
    expect(readImportIssues).toHaveBeenLastCalledWith("job-1");
  });

  it("allows explicit selection once, handles rejection safely, and permits an explicit retry", async () => {
    const { onSelect, view } = fixture();
    const first = deferred<void>();
    onSelect.mockReturnValueOnce(first.promise);
    render(view(SUCCEEDED));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Select table" });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(button.disabled).toBe(true);
    expect(onSelect.mock.calls).toEqual([[TABLE]]);

    await act(async () => first.reject(new Error("private host details")));
    expect(screen.getByRole("alert").textContent).toBe("Could not select the table. Try again.");
    expect(button.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(button);
    });
    const selected = screen.getByRole<HTMLButtonElement>("button", { name: "Table selected" });
    expect(selected.disabled).toBe(true);
    fireEvent.click(selected);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onSelect.mock.calls).toEqual([[TABLE], [TABLE]]);
  });

  it("renders the Russian catalog and preserves a zero-based JSON index", async () => {
    const { readImportIssues, view } = fixture("ru");
    readImportIssues.mockResolvedValueOnce(LAST_PAGE);
    render(view(SUCCEEDED));
    expect(screen.getByText("Импорт завершён")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Посмотреть ошибки" }));
    expect(await screen.findByText("Индекс JSON: 0, ключ: active")).toBeTruthy();
    expect(screen.getByText("Ячейка пропущена")).toBeTruthy();
  });
});
