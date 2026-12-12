import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { toBridgeError } from "../bridge";
import type { BridgeColumn, FormulaRegistry, FormulasExtension } from "../bridge";
import { formatFormulaText, isFormulaScalarType } from "../formula";
import { newMutationContext } from "../use-database-table";
import type { GridBodyProps } from "./models";
import type { useFormulaFilters } from "./use-formula-filters";
import { useFormulaPreview } from "./use-formula-preview";

interface FormulaEditorProps extends Pick<GridBodyProps, "tableId" | "readView"> {
  beginTypeChange: ReturnType<typeof useFormulaFilters>;
  columns: BridgeColumn[];
  formulas: FormulasExtension;
  schemaRevision: string;
  onClose: () => void;
}

function editorSchema({ tableId, columns, formulas, schemaRevision }: FormulaEditorProps) {
  const fields = columns
    .filter(
      (column) =>
        !column.computed && !column.formula && !column.system && !column.refKind && isFormulaScalarType(column.type)
    )
    .map(({ id, name }) => ({ columnId: id, name }));
  const targets = columns.flatMap(({ id, name, formula, type }) =>
    formula
      ? [{ id, name, type, registryVersion: formula.registryVersion, text: formatFormulaText(formula.expr, fields) }]
      : []
  );
  return { tableId, formulas, schemaRevision, fields, targets };
}

function useFormulaEditor(props: FormulaEditorProps) {
  // Rows may refresh while editing. Names, field IDs and the save precondition share one immutable baseline.
  const [schema] = useState(() => editorSchema(props));
  const { tableId, formulas, schemaRevision, fields, targets } = schema;
  const [target, setTarget] = useState(targets.at(0));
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
  const canSave = !saving && !!preview.input && !!columnName.trim();

  const selectTarget = (index: number) => {
    const column = targets[index];
    setTarget(column);
    setText(column?.text ?? "");
    setName("");
    setSaveError(undefined);
  };
  const save = async () => {
    if (!canSave || !preview.input || !mounted.current) return;
    if (!props.readView()) return;
    const finish = changesType && target ? props.beginTypeChange(target.id) : undefined;
    setSaving(true);
    setSaveError(undefined);
    try {
      await formulas.saveFormula(
        tableId,
        {
          ...preview.input,
          name: columnName,
          expectedSchemaRevision: schemaRevision,
        },
        newMutationContext()
      );
    } catch (error) {
      finish?.(false);
      if (mounted.current) {
        setSaveError(toBridgeError(error).message);
        setSaving(false);
      }
      return;
    }
    finish?.(true);
    if (mounted.current) props.onClose();
  };

  return {
    target,
    targets,
    selectTarget,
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
