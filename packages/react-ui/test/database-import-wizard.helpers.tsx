import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import { DatabaseImportWizard, DocblocksI18nProvider } from "../src";
import type {
  DatabaseBridge,
  DatabaseImportWizardProps,
  DatabaseProjection,
  ImportJob,
  ImportJobsExtension,
  ProjectedDatabaseBridge,
  TableRef,
} from "../src";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } satisfies DatabaseProjection;
const RUNNING = {
  jobId: "inventory-import",
  state: "running",
  processed: 0,
  total: 1,
  totals: { createdRows: 0, skippedRows: 0, skippedCells: 0 },
} satisfies ImportJob;
const TABLE = { id: "inventory", name: "Inventory", revision: "1" } satisfies TableRef;
const SUCCEEDED = { ...RUNNING, state: "succeeded", processed: 1, tableRef: TABLE } satisfies ImportJob;

type ProjectedDescriptor = Awaited<ReturnType<ProjectedDatabaseBridge["describeProtocol"]>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function wizardBridge() {
  const classic = createMemoryDatabaseBridge();
  const imports = {
    stageImport: vi.fn<ImportJobsExtension["stageImport"]>(),
    previewImport: vi.fn<ImportJobsExtension["previewImport"]>(),
    startImport: vi.fn<ImportJobsExtension["startImport"]>(),
    getImport: vi.fn<ImportJobsExtension["getImport"]>(),
    listImports: vi.fn<ImportJobsExtension["listImports"]>().mockResolvedValue([]),
    cancelImport: vi.fn<ImportJobsExtension["cancelImport"]>(),
    readImportIssues: vi.fn<ImportJobsExtension["readImportIssues"]>(),
  } satisfies ImportJobsExtension;
  async function describe(): Promise<ProjectedDescriptor> {
    const descriptor = await classic.describeProtocol();
    return { ...descriptor, capabilities: [...descriptor.capabilities, "importJobsV1"], projection: OFFER };
  }
  const projected = { ...classic, describeProtocol: vi.fn(describe), extensions: { imports } };
  const bridge = {
    ...classic,
    describeProtocol: vi.fn(classic.describeProtocol),
    openProjection: vi.fn<NonNullable<DatabaseBridge["openProjection"]>>().mockResolvedValue(projected),
  };
  return { bridge, projected, describe, imports };
}

function renderWizard(bridge: DatabaseBridge, canImport = true) {
  const onSelect = vi.fn<DatabaseImportWizardProps["onSelect"]>();
  const view = (bridge: DatabaseBridge, canImport: boolean) => (
    <DocblocksI18nProvider locale="en">
      <DatabaseImportWizard bridge={bridge} canImport={canImport} onSelect={onSelect} />
    </DocblocksI18nProvider>
  );
  const { rerender } = render(view(bridge, canImport));
  return { onSelect, update: (nextBridge: DatabaseBridge, grant = true) => rerender(view(nextBridge, grant)) };
}

async function clickButton(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

export { OFFER, RUNNING, SUCCEEDED, TABLE, clickButton, deferred, renderWizard, wizardBridge };
export type { ProjectedDescriptor };
