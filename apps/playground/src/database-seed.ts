import type { DatabaseBridge } from "docblocks-react-ui";

import type { BlockId, DatabaseAttrs, Doc } from "docblocks-core";

import { seedDemoTables } from "./database-seed-tables";
import { withLargeDemoPages } from "./large-table-seed";
import { createMemoryDatabaseBridge, withFormulaProjection } from "./memory-bridge";
import { withViewerProjection } from "./memory-bridge/formula-demo";
import { persistentDatabaseBridge } from "./persistent-bridge";

const params = new URLSearchParams(globalThis.window?.location.search);
const viewsDemo = import.meta.env.DEV && params.get("views") === "1";
const largeDemo = viewsDemo && params.get("large") === "1";
const databaseCanImport = import.meta.env.DEV && (viewsDemo || params.get("imports") === "1");
const formulaDemo = import.meta.env.DEV && (databaseCanImport || params.get("formulas") === "1");
const demoMemory = formulaDemo ? createMemoryDatabaseBridge() : undefined;
const baseBridge = demoMemory
  ? withFormulaProjection(demoMemory, viewsDemo, { ownerId: "demo", canImport: databaseCanImport })
  : persistentDatabaseBridge;
const databaseBridge: DatabaseBridge & { getRowCount?(tableId: string): number | undefined } = largeDemo
  ? {
      ...withLargeDemoPages(baseBridge),
      openProjection: async (offer) => withLargeDemoPages(await baseBridge.openProjection!(offer)),
    }
  : baseBridge;
const viewerDatabaseBridge = viewsDemo && demoMemory ? withViewerProjection(demoMemory) : databaseBridge;
if (formulaDemo) {
  void databaseBridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" }).then((handle) =>
    seedDemoTables(handle, true, largeDemo)
  );
} else {
  void seedDemoTables(databaseBridge);
}

/** The database seed the harness inserts (harness convenience; the user edits it in the block): the v1 inline form's contract (the rows and the columns stand in the document — the current model's types live in the bridge's external form, the catalog's stand over it). */
const DATABASE_COLUMNS: DatabaseAttrs["columns"] = [
  { id: "name", name: "Name", type: "text" },
  { id: "done", name: "Done", type: "checkbox" },
  { id: "status", name: "Status", type: "select", options: ["active", "done"] },
];

/** Seeds one database block (the seed columns + 2 rows with cell values) and returns its id. */
function seedDatabase(doc: Doc): BlockId {
  const id = doc.insertBlock("database", { columns: DATABASE_COLUMNS });
  const r1 = doc.insertRow(id);
  const r2 = doc.insertRow(id);
  doc.setCell(id, r1, "name", "First task");
  doc.setCell(id, r1, "done", false);
  doc.setCell(id, r1, "status", "active");
  doc.setCell(id, r2, "name", "Second task");
  doc.setCell(id, r2, "done", true);
  doc.setCell(id, r2, "status", "done");
  return id;
}

/** The catalog's database table (the external form's stand — the current model's types live in the bridge, not the inline form's legacy columns contract): the slug is deterministic, so the catalog doc's JSON golden (the block's `tableId` reference) stays byte-stable. */
const CATALOG_TABLE_ID = "table-catalog-demo";

/** Seeds the catalog's database block (the external form's reference to the harness' seeded `Catalog-demo` table) and returns its id. */
function seedCatalogDatabase(doc: Doc): BlockId {
  return doc.insertBlock("database", { tableId: CATALOG_TABLE_ID });
}

export { databaseBridge, databaseCanImport, seedCatalogDatabase, seedDatabase, viewerDatabaseBridge };
