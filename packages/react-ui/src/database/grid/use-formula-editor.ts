import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { toBridgeError } from "../bridge";
import type { BridgeColumn, FormulaRegistry, FormulasExtension } from "../bridge";
import { formatFormulaText, isFormulaScalarType } from "../formula";
import type { RunReversible } from "../use-database-table";
import type { GridBodyProps } from "./models";
import type { useFormulaFilters } from "./use-formula-filters";
import { useFormulaPreview } from "./use-formula-preview";

interface FormulaEditorProps extends Pick<GridBodyProps, "tableId" | "readView"> {
  beginTypeChange: ReturnType<typeof useFormulaFilters>;
  run?: RunReversible;
  columns: BridgeColumn[];
  formulas: FormulasExtension;
  schemaRevision: string;
  initialColumnId?: string;
  onClose: () => void;
}

function editorSchema({ tableId, columns, formulas, schemaRevision, initialColumnId }: FormulaEditorProps) {
  const fields = columns
    .filter(
      (column) =>
        !column.computed && !column.formula && !column.system && !column.refKind && isFormulaScalarType(column.type)
    )
    .map(({ id, name }) => ({ columnId: id, name }));
  const column = columns.find(({ id }) => id === initialColumnId);
  const target = column?.formula
    ? {
        ...column,
        registryVersion: column.formula.registryVersion,
        text: formatFormulaText(column.formula.expr, fields),
      }
    : undefined;
  return { tableId, formulas, schemaRevision, fields, target };
}

function useFormulaEditor(props: FormulaEditorProps) {
  // Rows may refresh while editing. Names, field IDs and the save precondition share one immutable baseline.
  const [schema] = useState(() => editorSchema(props));
  const { tableId, formulas, schemaRevision, fields, target } = schema;
  const [name, setName] = useState("");
  const [text, setText] = useState(target?.text ?? "");
  const [registry, setRegistry] = useState<FormulaRegistry>();
  const [registryError, setRegistryError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await formulas.getFormulaRegistry();
        if (active) setRegistry(result);
      } catch (error) {
        if (active) setRegistryError(toBridgeError(error).message);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [formulas]);

  const stale = schemaRevision !== props.schemaRevision || formulas !== props.formulas || tableId !== props.tableId;
  const incompatible = target && registry && target.registryVersion !== registry.version;
  const preview = useFormulaPreview({
    tableId,
    formulas,
    fields,
    text,
    columnId: target?.id,
    registry: stale || incompatible ? undefined : registry,
  });
  const resultType = preview.result?.resultType;
  const changesType = !!target && !!preview.input && resultType !== target.type;
  const columnName = target?.name ?? name.trim();
  const canSave = !!props.run && !saving && !!preview.input && !!columnName.trim();

  const save = async () => {
    if (!canSave || !preview.input || !mounted.current || !props.run) return;
    if (!props.readView()) return;
    const finish = changesType && target ? props.beginTypeChange(target.id) : undefined;
    setSaving(true);
    setSaveError(undefined);
    try {
      const input = { ...preview.input, name: columnName, expectedSchemaRevision: schemaRevision };
      await props.run("saveFormula", (ctx) => formulas.saveFormula(tableId, input, ctx), finish);
    } catch (error) {
      if (mounted.current) {
        setSaveError(toBridgeError(error).message);
        setSaving(false);
      }
      return;
    }
    if (mounted.current) props.onClose();
  };

  return {
    target,
    fields,
    name,
    setName,
    text,
    setText,
    registry,
    registryError,
    stale,
    incompatible,
    preview,
    changesType,
    saveError,
    canSave,
    saving,
    save,
  };
}

export { useFormulaEditor };
export type { FormulaEditorProps };
