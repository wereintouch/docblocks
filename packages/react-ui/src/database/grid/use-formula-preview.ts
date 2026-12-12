import { useEffect, useMemo, useState } from "react";

import { toBridgeError } from "../bridge";
import type { FormulaPreview, FormulaRegistry, FormulasExtension } from "../bridge";
import { parseFormulaText } from "../formula";
import type { FormulaParserField } from "../formula";

const PREVIEW_DELAY_MS = 250;

interface PreviewOptions {
  tableId: string;
  formulas: FormulasExtension;
  registry: FormulaRegistry | undefined;
  fields: FormulaParserField[];
  columnId?: string;
  text: string;
}

function useFormulaPreview({ tableId, formulas, registry, fields, columnId, text }: PreviewOptions) {
  const parsed = useMemo(() => {
    if (!registry || !text.trim()) return null;
    return parseFormulaText(text, { fields, registryFunctions: registry.functions.map(({ id }) => id) });
  }, [text, registry, fields]);
  const request = useMemo(() => {
    if (!registry || !parsed?.ok) return null;
    const target = columnId === undefined ? {} : { columnId };
    return { ...target, expr: parsed.expr, registryVersion: registry.version };
  }, [columnId, parsed, registry]);
  const [response, setResponse] = useState<{
    request: NonNullable<typeof request>;
    result?: FormulaPreview;
    error?: string;
  }>();

  useEffect(() => {
    if (!request) return;
    let active = true;
    const preview = async () => {
      try {
        const result = await formulas.previewFormula(tableId, request);
        if (active) setResponse({ request, result });
      } catch (error) {
        if (active) setResponse({ request, error: toBridgeError(error).message });
      }
    };
    const timer = window.setTimeout(() => void preview(), PREVIEW_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [formulas, tableId, request]);

  // Invalidate the previous result during render, including the debounce interval.
  const current = response?.request === request ? response : undefined;
  const result = current?.result;
  const approved = result && result.resultType !== null && result.diagnostics.length === 0;
  return {
    input: approved ? request : null,
    result,
    pending: request !== null && !current,
    error: current?.error,
    parseError: parsed && !parsed.ok ? parsed.diagnostics[0]?.code : undefined,
  };
}

export { useFormulaPreview };
