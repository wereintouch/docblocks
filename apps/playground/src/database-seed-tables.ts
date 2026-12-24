/**
 * The demo tables' idempotent seed over the persistent bridge: the
 * canonical Demo / Audit-demo / Projects / Catalog-demo tables (the system
 * enum table first). The seed converges the standing state — an idempotent
 * upsert over the persisted snapshot's restore: the tables adopt by the
 * name's slug, a standing column adopts by its name (the missing reference
 * stands the update's adoption), and a standing row adopts by its
 * identifying cell's value; the missing system table / columns / rows are
 * created.
 */
import type { DatabaseBridge } from "docblocks-react-ui";

import { createSeedHelpers } from "./database-seed-helpers";
import { seedLargeDemo } from "./large-table-seed";

/** The persistent bridge's demo tables (the seed converges the standing
 *  state to the canonical demo tables — the helpers' idempotent upserts).
 *  The e2e bridge suite and the slash picker demo read from it. */
async function seedDemoTables(bridge: DatabaseBridge, exact = false, large = false): Promise<void> {
  const scalar = (value: number) => (exact ? String(value) : value);
  const { ensureTable, ensureColumn, ensureRows } = createSeedHelpers(bridge);

  // The enum's options' system table (the hidden stand — the `listTables`
  // stands it out; the option's row IS the option: the row id stands the
  // option's value, the `name` column the label, the `color` column the
  // chip's hex).
  const enumTableId = await ensureTable("Statuses-enum", true);
  const enumNameColumn = await ensureColumn(enumTableId, { name: "name", type: "text" });
  const enumColorColumn = await ensureColumn(enumTableId, { name: "color", type: "text" });
  const options = await ensureRows(enumTableId, enumNameColumn.id, [
    { key: "todo", cells: { [enumNameColumn.id]: "todo", [enumColorColumn.id]: "#f4e07d" } },
    { key: "doing", cells: { [enumNameColumn.id]: "doing", [enumColorColumn.id]: "#93b4f2" } },
    { key: "done", cells: { [enumNameColumn.id]: "done", [enumColorColumn.id]: "#97e3a8" } },
  ]);

  const demoId = await ensureTable("Demo");
  const titleColumn = await ensureColumn(demoId, { name: "Title", type: "text" });
  const countColumn = await ensureColumn(demoId, { name: "Count", type: "integer" });
  const doneColumn = await ensureColumn(demoId, { name: "Done", type: "boolean" });
  const statusColumn = await ensureColumn(demoId, {
    name: "Status",
    type: "text",
    reference: {
      kind: "enum",
      tableId: enumTableId,
      many: false,
      displayColumnId: enumNameColumn.id,
      colorColumnId: enumColorColumn.id,
    },
  });
  await ensureRows(demoId, titleColumn.id, [
    {
      key: "First task",
      cells: {
        [titleColumn.id]: "First task",
        [countColumn.id]: scalar(1),
        [doneColumn.id]: false,
        [statusColumn.id]: options["todo"] ?? null,
      },
    },
    {
      key: "Second task",
      cells: {
        [titleColumn.id]: "Second task",
        [countColumn.id]: scalar(2),
        [doneColumn.id]: true,
        [statusColumn.id]: options["done"] ?? null,
      },
    },
    {
      key: "Third task",
      cells: {
        [titleColumn.id]: "Third task",
        [countColumn.id]: scalar(3),
        [doneColumn.id]: false,
        [statusColumn.id]: options["doing"] ?? null,
      },
    },
  ]);

  if (large) {
    await seedLargeDemo(
      bridge,
      demoId,
      { title: titleColumn.id, count: countColumn.id, done: doneColumn.id, status: statusColumn.id },
      options
    );
  }

  // The catalog's table (the external form's stand — the catalog doc's
  // database block references it; the deterministic id's stand over the
  // JSON golden's byte-stability — `table-catalog-demo`, the
  // `CATALOG_TABLE_ID`'s value).
  const catalogId = await ensureTable("Catalog-demo");
  const catalogNameColumn = await ensureColumn(catalogId, { name: "Name", type: "text" });
  const catalogDoneColumn = await ensureColumn(catalogId, { name: "Done", type: "boolean" });
  const catalogStatusColumn = await ensureColumn(catalogId, {
    name: "Status",
    type: "text",
    reference: {
      kind: "enum",
      tableId: enumTableId,
      many: false,
      displayColumnId: enumNameColumn.id,
      colorColumnId: enumColorColumn.id,
    },
  });
  await ensureRows(catalogId, catalogNameColumn.id, [
    {
      key: "First task",
      cells: {
        [catalogNameColumn.id]: "First task",
        [catalogDoneColumn.id]: false,
        [catalogStatusColumn.id]: options["todo"] ?? null,
      },
    },
    {
      key: "Second task",
      cells: {
        [catalogNameColumn.id]: "Second task",
        [catalogDoneColumn.id]: true,
        [catalogStatusColumn.id]: options["done"] ?? null,
      },
    },
  ]);

  // The system columns' demo (the consumer's contract): a plain table +
  // the id / created / updated system columns (the read-only values come
  // from the row's own system fields — the id is the row id, the instants
  // are stamped by the bridge).
  const auditId = await ensureTable("Audit-demo");
  const auditNameColumn = await ensureColumn(auditId, { name: "Name", type: "text" });
  await ensureColumn(auditId, { name: "ID", type: "uuid", system: "id" });
  await ensureColumn(auditId, { name: "Created", type: "timestamptz", system: "created" });
  await ensureColumn(auditId, { name: "Updated", type: "timestamptz", system: "updated" });
  await ensureRows(auditId, auditNameColumn.id, [
    { key: "first", cells: { [auditNameColumn.id]: "first" } },
    { key: "second", cells: { [auditNameColumn.id]: "second" } },
  ]);

  // A second demo table with a spread of PostgreSQL types (the per-type
  // cell editors / filter inputs read from it; the e2e suite only reads
  // the demo table, so this stays purely a dev-harness fixture).
  const projectsId = await ensureTable("Projects");
  const codeColumn = await ensureColumn(projectsId, { name: "Code", type: "text" });
  const budgetColumn = await ensureColumn(projectsId, { name: "Budget", type: "double precision" });
  const progressColumn = await ensureColumn(projectsId, { name: "Progress", type: "numeric" });
  const startedColumn = await ensureColumn(projectsId, { name: "Started", type: "date" });
  const deadlineColumn = await ensureColumn(projectsId, { name: "Deadline", type: "timestamptz" });
  const archivedColumn = await ensureColumn(projectsId, { name: "Archived", type: "boolean" });
  await ensureRows(projectsId, codeColumn.id, [
    {
      key: "alpha",
      cells: {
        [codeColumn.id]: "alpha",
        [budgetColumn.id]: 12000,
        [progressColumn.id]: scalar(0.75),
        [startedColumn.id]: "2026-09-01",
        [deadlineColumn.id]: "2026-12-15T18:00",
        [archivedColumn.id]: false,
      },
    },
    {
      key: "beta",
      cells: {
        [codeColumn.id]: "beta",
        [budgetColumn.id]: 8500,
        [progressColumn.id]: scalar(0.2),
        [startedColumn.id]: "2026-10-01",
        [deadlineColumn.id]: "2027-01-20T09:30",
        [archivedColumn.id]: false,
      },
    },
    {
      key: "gamma",
      cells: {
        [codeColumn.id]: "gamma",
        [budgetColumn.id]: 4300,
        [progressColumn.id]: scalar(1),
        [startedColumn.id]: "2026-08-12",
        [deadlineColumn.id]: "2026-10-31T12:00",
        [archivedColumn.id]: true,
      },
    },
  ]);
}

export { seedDemoTables };
