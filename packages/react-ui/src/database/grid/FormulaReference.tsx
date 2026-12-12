import { useTranslation } from "react-i18next";

import type { FormulaFunctionDescriptor, FormulaRegistry } from "../bridge";
import { type FormulaParserField, formatFormulaText } from "../formula";

function signature(descriptor: FormulaFunctionDescriptor) {
  const args = descriptor.arguments.map(({ types }) => types.join("|"));
  if (descriptor.restArgument) args.push(`${descriptor.restArgument.types.join("|")}…`);
  const { result } = descriptor;
  const type = result.kind === "fixed" ? result.type : result.kind;
  return `${descriptor.id}(${args.join(", ")}) → ${type}`;
}

function FormulaReference({ registry, fields }: { registry: FormulaRegistry; fields: FormulaParserField[] }) {
  const { t } = useTranslation("database");
  const functions = registry.functions.map((descriptor) => <span key={descriptor.id}>{signature(descriptor)}</span>);
  const labels = fields.map(({ columnId, name }) => {
    const token = formatFormulaText({ kind: "field", columnId }, fields);
    const label = token.startsWith("@") ? `${name}: ${token}` : token;
    return <span key={columnId}>{label}</span>;
  });
  const listClass = "mt-1 flex max-h-36 flex-col gap-0.5 overflow-y-auto pl-2 font-mono";
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
      {labels.length > 0 && (
        <details>
          <summary className="cursor-pointer select-none">{t("formula.fieldsLabel")}</summary>
          <div className={listClass}>{labels}</div>
        </details>
      )}
      <details data-slot="docblocks/database-formula-functions">
        <summary className="cursor-pointer select-none">{t("formula.functionsLabel")}</summary>
        <div className={listClass}>{functions}</div>
      </details>
    </div>
  );
}

export { FormulaReference };
