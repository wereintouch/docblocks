// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";

import { ImportFilePicker } from "../src/database/import-wizard/setup/ImportFilePicker";
import { createDocblocksI18nInstance } from "../src/i18n";
import en from "../src/i18n/locales/en/database-import-setup.json";
import ru from "../src/i18n/locales/ru/database-import-setup.json";

afterEach(cleanup);

it.each([
  ["en", en, "Choose file", "Replace file", "CSV, XLSX or JSON", "5 bytes"],
  ["ru", ru, "Выбрать файл", "Заменить файл", "CSV, XLSX или JSON", "5 байт"],
] as const)("shows an accessible picker and selected file in %s", (language, catalog, choose, replace, hint, size) => {
  const i18n = createDocblocksI18nInstance(language);
  i18n.addResourceBundle(language, "databaseImportSetup", catalog);
  const onFile = vi.fn();
  const view = (file: File | null, disabled = false) => (
    <I18nextProvider i18n={i18n}>
      <ImportFilePicker file={file} disabled={disabled} onFile={onFile} />
    </I18nextProvider>
  );
  const { rerender } = render(view(null));
  const input = screen.getByLabelText<HTMLInputElement>(choose);
  const click = vi.spyOn(input, "click");
  fireEvent.click(screen.getByRole("button", { name: choose }));
  expect(click).toHaveBeenCalledOnce();
  expect(screen.getByText(hint)).toBeTruthy();
  const file = new File(["12345"], "records.csv");
  fireEvent.change(input, { target: { files: [file] } });
  expect(onFile).toHaveBeenCalledWith(file);
  expect(input.value).toBe("");
  rerender(view(file));
  expect(screen.getByText("records.csv")).toBeTruthy();
  expect(screen.getByText(size)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: replace }));
  expect(click).toHaveBeenCalledTimes(2);
  fireEvent.change(input, { target: { files: [file] } });
  expect(onFile).toHaveBeenCalledTimes(2);
  rerender(view(file, true));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: replace }).disabled).toBe(true);
  expect(input.disabled).toBe(true);
});
