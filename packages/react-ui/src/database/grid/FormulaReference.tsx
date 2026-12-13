import { useTranslation } from "react-i18next";

import type { FormulaFunctionDescriptor, FormulaRegistry } from "../bridge";
import { type FormulaParserField, formatFormulaText } from "../formula";

function signature(descriptor: FormulaFunctionDescriptor) {
  const args = descriptor.arguments.map(({ types }) => types.join(" | "));
  if (descriptor.restArgument) args.push(`${descriptor.restArgument.types.join(" | ")}…`);
  return `${descriptor.id}(${args.join(", ")})`;
}

function FormulaReference({ registry, fields }: { registry: FormulaRegistry; fields: FormulaParserField[] }) {
  const { t } = useTranslation("database");
  const labels = fields.map(({ columnId, name }) => {
    const token = formatFormulaText({ kind: "field", columnId }, fields);
    const label = token.startsWith("@") ? `${name}: ${token}` : token;
    return (
      <span key={columnId} className="break-all">
        {label}
      </span>
    );
  });
  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs text-muted-foreground">
      {labels.length > 0 && (
        <details>
          <summary className="cursor-pointer select-none">{t("formula.fieldsLabel")}</summary>
          <div className="mt-1 flex max-h-36 flex-col gap-1 overflow-y-auto pl-2 font-mono">{labels}</div>
        </details>
      )}
      <details data-slot="docblocks/database-formula-functions">
        <summary className="cursor-pointer select-none">{t("formula.functionsLabel")}</summary>
        <div className="mt-1 grid max-h-48 min-w-0 gap-2 overflow-y-auto pl-2">
          {registry.functions.map((descriptor) => (
            <div key={descriptor.id} className="grid min-w-0 gap-1 border-b border-border pb-2">
              <div className="text-sm font-medium wrap-anywhere text-foreground">
                {t(`formula.functionDescriptions.${descriptor.id}`, { defaultValue: descriptor.id })}
              </div>
              <div className="font-mono wrap-anywhere">{signature(descriptor)}</div>
              <div className="wrap-break-word">
                {t("formula.resultLabel")}:{" "}
                {descriptor.result.kind === "fixed"
                  ? descriptor.result.type
                  : t(`formula.resultInference.${descriptor.result.kind}`)}
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

export { FormulaReference };
