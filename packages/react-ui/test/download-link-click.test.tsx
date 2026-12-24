// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { CREATED_AT, FILE_ID, makeMetaStore } from "./blob-meta.helpers";

afterEach(cleanup);

it("leaves a relative file download to the browser's native click action", async () => {
  const { store } = makeMetaStore({
    meta: { name: "notes.txt", mimeType: "text/plain" },
    downloadUrl: () => "#attachment",
  });
  const doc = createDoc({ id: "download-link-click", createdAt: CREATED_AT });
  doc.insertBlock("file", { fileId: FILE_ID });
  render(
    <EditorProvider doc={doc} blobStore={store}>
      <Editor />
    </EditorProvider>
  );
  const link = await screen.findByRole("link", { name: "Download the file" });
  const icon = link.querySelector("svg")!;
  let editorPreventedDefault: boolean | undefined;
  document.addEventListener(
    "click",
    (event) => {
      editorPreventedDefault = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true }
  );

  fireEvent.mouseDown(icon, { button: 0 });
  fireEvent.click(icon, { button: 0 });

  expect(editorPreventedDefault).toBe(false);
});
