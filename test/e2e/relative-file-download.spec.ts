import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { SETTLE, expectStays, openPane } from "./helpers";

const DOWNLOAD_PATH = "/relative-download.txt";
const FILE_NAME = "relative-notes.txt";
const BODY = "attachment served from a relative URL\n";

for (const mode of ["edit", "view"] as const) {
  test(`downloads a relative attachment without navigating in ${mode} mode`, async ({ page }) => {
    await openPane(page, "a", `relative-file-download-${mode}`);
    await page.evaluate(
      async ({ path, name, body }) => {
        const moduleUrl = "/src/blob-fixtures.ts";
        const { blobStore } = (await import(moduleUrl)) as typeof import("../../apps/playground/src/blob-fixtures");
        const fileId = await blobStore.upload(new File([body], name, { type: "text/plain" }));
        blobStore.downloadUrl = () => path;
        const doc = window.__paneDocs?.a;
        if (doc == null) throw new Error("Document pane is not mounted");
        doc.insertBlock("file", { fileId });
      },
      { path: DOWNLOAD_PATH, name: FILE_NAME, body: BODY }
    );

    const editor = page.locator('[data-testid="doc-a"] [data-slot="docblocks/editor"]');
    if (mode === "view") {
      await page.locator('[data-slot="docblocks/doc-header-mode"]').getByRole("button", { name: "View mode" }).click();
      await expect(editor).toHaveAttribute("data-readonly", "true");
    }
    const link = editor.locator('[data-slot="docblocks/file-download"]');
    await expect(link).toHaveAttribute("href", DOWNLOAD_PATH, SETTLE);
    const editorUrl = page.url();
    const [download] = await Promise.all([page.waitForEvent("download", SETTLE), link.click()]);
    expect(download.suggestedFilename()).toBe(FILE_NAME);
    expect(await readFile(await download.path(), "utf8")).toBe(BODY);
    await expectStays(() => expect(page).toHaveURL(editorUrl));
  });
}
