import type { Column, ImportJob, TableRef } from "docblocks-react-ui";

import { allocateTableId } from "../bridge-tables";
import { planNewConversionCatalog } from "../conversion-enum-catalog";
import type { MemoryBridgeCore } from "../core";
import type { MemoryBridgeOptions, MemoryTable } from "../models";
import { restoreTables } from "../persistence";
import { nextRevision, nowInstant, tableRefOf } from "../rows";
import { columnIdAt } from "../schema";
import { clone } from "../utils";
import type { ImportPlan } from "./models";

interface Publication {
  job: ImportJob;
}

/** A private baseline, not a series of observable schema and row operations. */
function prepare(core: MemoryBridgeCore, name: string, plan: ImportPlan) {
  const id = allocateTableId(core, name);
  const baseline = restoreTables({ tables: [{ id, name, columns: [], rows: [] }] });
  const table = baseline.get(id)!;
  const detached = { ...core, tables: new Map([...core.tables, ...baseline]) };
  const additions: MemoryTable[] = [table];
  const fields = plan.preview.columns
    .filter((field) => !field.skip)
    .map((field, position) => {
      const column: Column = {
        id: columnIdAt(id, ++table.nextColumnSeq),
        position,
        name: field.name,
        type: field.type === "enum" ? "text" : field.type,
        nullable: field.nullable,
        revision: nextRevision(table),
      };
      table.columns.push(column);
      const catalog = field.type === "enum" ? planNewConversionCatalog(detached, table, column) : undefined;
      if (catalog) {
        column.reference = catalog.reference;
        for (const option of field.enumOptions ?? []) catalog.optionId(option.name);
        catalog.publish();
        additions.push(detached.tables.get(catalog.reference.tableId)!);
      }
      return { key: field.sourceKey, id: column.id, catalog };
    });
  const instant = nowInstant();
  return {
    appendThrough(processed: number) {
      while ((plan.positions[table.rows.length] ?? Infinity) <= processed) {
        const source = plan.rows[table.rows.length]!.cells;
        const cells: Record<string, unknown> = {};
        for (const field of fields) {
          const value = source[field.key] ?? null;
          cells[field.id] = field.catalog && typeof value === "string" ? field.catalog.optionId(value) : value;
        }
        const seq = ++table.nextRowSeq;
        table.rows.push({
          id: `r-${id}-${seq}`,
          orderKey: seq,
          revision: nextRevision(table),
          cells,
          createdAt: instant,
          updatedAt: instant,
          deletedAt: null,
          deletedRevision: null,
        });
      }
    },
    commit(): TableRef {
      // A concurrent publication may have taken a planned ID while this job
      // yielded. Reallocate the complete baseline in this synchronous turn.
      if (additions.some((entry) => core.tables.has(entry.id))) {
        const replacement = prepare(core, name, plan);
        replacement.appendThrough(plan.preview.totals.dataRows);
        return replacement.commit();
      }
      const ref = tableRefOf(table);
      for (const entry of additions) core.tables.set(entry.id, entry);
      return ref;
    },
  };
}

async function runImport(
  core: MemoryBridgeCore,
  options: MemoryBridgeOptions,
  entry: Publication,
  name: string,
  plan: ImportPlan,
  allowed: () => boolean
) {
  if (entry.job.state !== "queued") return;
  const job: ImportJob = { ...entry.job, state: "running" };
  entry.job = job;
  try {
    const publication = prepare(core, name, plan);
    const batch = Math.min(500, Math.max(1, Math.floor(job.total / 2)));
    do {
      job.processed = Math.min(job.processed + batch, job.total);
      publication.appendThrough(job.processed);
      if (options.importCheckpoint) await options.importCheckpoint(clone(job));
      else await new Promise<void>((resolve) => setTimeout(resolve, 0));
      // Cancellation replaces the active record. No callback or await separates
      // this last check, installing the tables and exposing the successful job.
      if (entry.job !== job) return;
      if (!allowed()) throw new Error("Import permission lost.");
    } while (job.processed < job.total);
    const { createdRows, skippedRows, skippedCells } = plan.preview.totals;
    const tableRef = publication.commit();
    entry.job = { ...job, state: "succeeded", totals: { createdRows, skippedRows, skippedCells }, tableRef };
    options.onCommit?.();
  } catch {
    if (entry.job === job)
      entry.job = {
        ...job,
        state: "failed",
        error: { code: "validation", message: "The table could not be imported." },
      };
  }
}

export { runImport };
