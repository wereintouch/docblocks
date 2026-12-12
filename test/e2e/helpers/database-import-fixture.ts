import type { Page } from "@playwright/test";
import type { ImportJob, ImportJobsExtension, ImportPreview, StagedImport } from "docblocks-react-ui";

const IMPORT_FILE = { name: "tasks.csv", mimeType: "text/csv", contents: "Task\nInspect the sample\n" };
const IMPORT_SAMPLE = "Inspect the sample";

async function installDatabaseImportFixture(page: Page): Promise<void> {
  await page.addInitScript(
    ({ fileName, contents, sample }) => {
      window.__createDatabaseImportBridge = (bridge) => {
        const source: StagedImport = {
          sourceId: "fixture-source",
          sheets: [],
          defaults: { format: "csv", encoding: "utf-8", range: { header: { kind: "auto" } } },
          limits: { maxFileBytes: 1024, maxExpandedBytes: 1024, maxRows: 10, maxColumns: 10, maxCells: 100 },
        };
        const totals = { createdRows: 1, skippedRows: 0, skippedCells: 0 };
        const preview: ImportPreview = {
          previewId: "fixture-preview",
          sheet: null,
          range: {
            kind: "grid",
            header: { kind: "header", firstRow: 1, lastRow: 1 },
            firstColumn: 1,
            lastColumn: 1,
            lastDataRow: 2,
          },
          columns: [{ sourceKey: "task", name: "Task", type: "text", nullable: true, skip: false }],
          sample: [{ location: { kind: "grid", sheet: null, row: 2 }, cells: { task: sample } }],
          totals: { ...totals, dataRows: 1 },
          issues: [],
        };
        let staged = false;
        let previewed = false;
        let job: ImportJob | undefined;
        function requireJob(jobId: string): ImportJob {
          if (job?.jobId !== jobId) throw new Error("Unknown fixture import job");
          return job;
        }
        function mutationContext() {
          return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
        }

        const imports: ImportJobsExtension = {
          async stageImport(file) {
            if (file.name !== fileName || (await file.text()) !== contents) throw new Error("Unexpected upload");
            staged = true;
            return source;
          },
          async previewImport(sourceId, settings) {
            if (!staged || sourceId !== source.sourceId || settings.format !== "csv") {
              throw new Error("Unexpected import preview request");
            }
            previewed = true;
            return preview;
          },
          async startImport({ jobId, previewId, name }, context) {
            if (!previewed || previewId !== preview.previewId || job) throw new Error("Unexpected import start");
            const { result: tableRef } = await bridge.createTable({ name }, context);
            const { result: column } = await bridge.createColumn(
              tableRef.id,
              { column: { name: "Task", type: "text", position: 0, nullable: true } },
              mutationContext()
            );
            await bridge.batchRows(
              tableRef.id,
              { ops: [{ op: "create", row: { [column.id]: sample }, beforeRowId: null }] },
              mutationContext()
            );
            job = { jobId, state: "succeeded", tableRef, processed: 1, total: 1, totals };
            return job;
          },
          getImport: async (jobId) => requireJob(jobId),
          listImports: async () => (job ? [job] : []),
          cancelImport: async (jobId) => requireJob(jobId),
          readImportIssues: async (jobId) => {
            requireJob(jobId);
            return { items: [], nextCursor: null };
          },
        };
        return {
          ...bridge,
          async openProjection(projection) {
            if (projection.revision !== "DBX/1" || projection.scalarProfile !== "exact-v1")
              throw new Error("Unexpected projection");
            return {
              ...bridge,
              extensions: { imports },
              async describeProtocol() {
                const descriptor = await bridge.describeProtocol();
                return { ...descriptor, projection, capabilities: [...descriptor.capabilities, "importJobsV1"] };
              },
              subscribeTable(id, input, observer) {
                return bridge.subscribeTable(id, input, {
                  ...observer,
                  ready: ({ protocol, ...info }) =>
                    observer.ready({
                      ...info,
                      protocol: { ...protocol, projection, capabilities: [...protocol.capabilities, "importJobsV1"] },
                    }),
                });
              },
            };
          },
        };
      };
    },
    { fileName: IMPORT_FILE.name, contents: IMPORT_FILE.contents, sample: IMPORT_SAMPLE }
  );
}

export { IMPORT_FILE, IMPORT_SAMPLE, installDatabaseImportFixture };
