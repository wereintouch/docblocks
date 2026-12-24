// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { DBX_REVISION } from "../src/database/bridge";
import type { DatabaseProjection } from "../src/database/bridge";
import { EditorProvider } from "../src/editor-provider";

const EXACT = { revision: DBX_REVISION, scalarProfile: "exact-v1" } satisfies DatabaseProjection;
afterEach(cleanup);

it.each([undefined, EXACT])("hides untrusted bridge failures in the database UI: %s", async (projection) => {
  const base = createMemoryDatabaseBridge();
  const bridge = {
    ...base,
    describeProtocol: async () => {
      throw new Error("private server detail");
    },
  };
  const doc = createDoc({ id: "unknown-error" });
  doc.insertBlock("database", { tableId: "table" });
  const { container } = render(
    <EditorProvider doc={doc} databaseBridge={bridge} databaseProjection={projection}>
      <Editor />
    </EditorProvider>
  );
  expect(await screen.findByText("The request failed.")).toBeTruthy();
  expect(container.textContent).not.toContain("private server detail");
});
