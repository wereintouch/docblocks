import type { Column, DomainEvent, FormulasExtension } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";
import { FORMULA_REGISTRY_1, validateFormula } from "docblocks-react-ui/formula";

import { columnLogicalRevision, forgetColumnLogicalRevision, rememberColumnLogicalRevision } from "./column-lineage";
import { noOpReceipt } from "./core";
import type { MemoryBridgeCore } from "./core";
import {
  assertBoundedFormulaExpression,
  assertFormulaColumnRestorable,
  coerceDefinition,
  formulaFieldSpecs,
} from "./formula-fields";
import { REVERSIBLE } from "./history";
import type { MemoryReversal } from "./history";
import type { MemoryTable } from "./models";
import { assertCas, nextRevision } from "./rows";
import { columnIdAt, reindexColumns } from "./schema";
import { clone, deepEqual } from "./utils";
import { repairFilters, reverseFilters } from "./views/repair";

interface FormulaPreimage {
  column: Column;
  logicalRevision: string;
}

function captureFormulaPreimage(table: MemoryTable, column: Column): FormulaPreimage {
  return { column: clone(column), logicalRevision: columnLogicalRevision(table, column) };
}

function reverseFormula(
  columnId: string,
  expectedLogicalRevision: string | undefined,
  target?: FormulaPreimage
): MemoryReversal {
  const reverse: MemoryReversal = (table) => {
    const index = table.columns.findIndex((column) => column.id === columnId);
    const current = table.columns[index];
    const currentLogicalRevision = current && columnLogicalRevision(table, current);
    if (
      currentLogicalRevision !== expectedLogicalRevision ||
      table.detachedColumns.some((column) => column.id === columnId)
    ) {
      throw new BridgeError("conflict", "The formula column has changed since the operation.");
    }
    if (target !== undefined) {
      assertFormulaColumnRestorable(table, target.column);
      if (target.logicalRevision === currentLogicalRevision) return reverse;
    }
    const previous = current === undefined ? undefined : captureFormulaPreimage(table, current);
    const revision = nextRevision(table);
    const schemaRevision = nextRevision(table);
    const events: DomainEvent[] = [];
    if (target !== undefined) {
      const replacement = { ...clone(target.column), revision };
      if (current === undefined) {
        table.columns.splice(Math.min(replacement.position, table.columns.length), 0, replacement);
      } else {
        table.columns[index] = replacement;
      }
      rememberColumnLogicalRevision(table, replacement, target.logicalRevision);
      events.push({
        type: current === undefined ? "field.restored" : "field.updated",
        payload: { column: replacement, schemaRevision },
      });
    } else {
      forgetColumnLogicalRevision(table, columnId);
      table.columns.splice(index, 1);
    }
    reindexColumns(table);
    table.schemaRevision = schemaRevision;
    return {
      revisions: { [columnId]: revision },
      events,
      // A deletion delta requires a preimage, which belongs only to the private redo.
      invalidate: target === undefined,
      next: reverseFormula(columnId, target?.logicalRevision, previous),
    };
  };
  return reverse;
}

function buildSaveFormula(core: MemoryBridgeCore): FormulasExtension["saveFormula"] {
  return async (tableId, input, ctx) => {
    const table = core.tableOf(tableId);
    const name = typeof input?.name === "string" ? input.name : "";
    if (name.trim() === "") throw new BridgeError("validation", "The formula column name must be non-empty.");
    const definition = coerceDefinition(input);
    if (definition === undefined) {
      throw new BridgeError("validation", "The formula requires an expression and registry version.");
    }
    const { columnId, expectedSchemaRevision } = input;
    if (typeof expectedSchemaRevision !== "string" || expectedSchemaRevision === "") {
      throw new BridgeError("validation", "The formula save requires an expected schema revision.");
    }
    if (columnId !== undefined && typeof columnId !== "string") {
      throw new BridgeError("validation", "The formula column ID must be a string.");
    }
    assertBoundedFormulaExpression(definition.expr);
    const fingerprint = core.fingerprintOf("saveFormula", {
      tableId,
      columnId: columnId ?? null,
      name,
      formula: definition,
      expectedSchemaRevision,
    });
    return core.idempotent(ctx, fingerprint, (stageCommit) => {
      assertCas(
        table.schemaRevision,
        expectedSchemaRevision,
        (code, message) => {
          throw new BridgeError(code, message);
        },
        "the table's schema"
      );
      if (definition.registryVersion !== FORMULA_REGISTRY_1.version) {
        throw new BridgeError("validation", "The formula registry version is not supported.", {
          details: { reason: "unsupported_registry_version" },
        });
      }
      const validation = validateFormula({
        expr: definition.expr,
        registry: FORMULA_REGISTRY_1,
        fields: formulaFieldSpecs(table),
      });
      if (validation.diagnostics.length > 0 || validation.resultType === null) {
        const code = validation.diagnostics[0]?.code ?? "invalid_expression";
        throw new BridgeError("validation", `The formula is invalid (${code}).`, { details: { reason: code } });
      }
      const index = columnId === undefined ? -1 : table.columns.findIndex(({ id }) => id === columnId);
      const current = table.columns[index];
      if (columnId !== undefined && current === undefined) {
        throw new BridgeError("invalid_column", `The column "${columnId}" is unknown.`);
      }
      if (current !== undefined && (current.formula === undefined || current.system || current.reference)) {
        throw new BridgeError("validation", "The target column is not an editable formula column.");
      }
      const previous = current === undefined ? undefined : captureFormulaPreimage(table, current);
      if (previous !== undefined && previous.column.name === name && deepEqual(previous.column.formula, definition)) {
        core.history.register(
          table.id,
          ctx.operationId,
          reverseFormula(previous.column.id, previous.logicalRevision, previous)
        );
        return noOpReceipt(ctx, table, REVERSIBLE);
      }
      const formula = clone(definition);
      const revision = nextRevision(table);
      const column: Column =
        current === undefined
          ? {
              id: columnIdAt(table.id, ++table.nextColumnSeq),
              name,
              position: table.columns.length,
              type: validation.resultType,
              nullable: true,
              revision,
              formula,
            }
          : {
              ...current,
              name,
              type: validation.resultType,
              nullable: validation.resultType === current.type ? current.nullable : true,
              revision,
              formula,
            };
      if (current === undefined) table.columns.push(column);
      else table.columns[index] = column;
      forgetColumnLogicalRevision(table, column.id);
      table.schemaRevision = nextRevision(table);
      const repairs =
        current !== undefined && current.type !== column.type ? repairFilters(core, tableId, column.id) : null;
      const receipt = stageCommit(table, REVERSIBLE, { [column.id]: revision }, [
        {
          type: current === undefined ? "field.created" : "field.updated",
          payload: { column, schemaRevision: table.schemaRevision },
        },
      ]);
      const reverse = reverseFormula(column.id, revision, previous);
      core.history.register(
        table.id,
        ctx.operationId,
        repairs === null ? reverse : reverseFilters(core, tableId, column.id, repairs, reverse)
      );
      return receipt;
    });
  };
}

export { buildSaveFormula };
