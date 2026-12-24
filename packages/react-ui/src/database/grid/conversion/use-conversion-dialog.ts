import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { isBridgeError } from "../../bridge";
import type {
  BridgeColumn,
  ConversionOption,
  ConversionPreview,
  ConversionTarget,
  ConversionsExtension,
} from "../../bridge";
import {
  conversionNeedsTimezone,
  conversionSource,
  conversionTargetKey,
  conversionTargetOptions,
} from "./conversion-targets";

interface ConversionDialogProps {
  tableId: string;
  column: BridgeColumn;
  conversions: ConversionsExtension;
  onApply: (previewId: string) => Promise<void>;
  onClose: () => void;
  onIssue: (rowId: string) => void;
  checkStatus?: () => void;
}

type ConversionOptionsState =
  { kind: "loading" } | { kind: "failed"; message?: string } | { kind: "ready"; options: ConversionOption[] };

type ConversionCheck =
  | { kind: "idle" | "pending" }
  | { kind: "ready"; preview: ConversionPreview }
  | { kind: "failed" | "applyFailed" | "conflict"; message?: string };

function safeConversionMessage(error: unknown): string | undefined {
  return isBridgeError(error) && typeof error.message === "string" ? error.message : undefined;
}

function useConversionDialog({ tableId, column, conversions, onApply, onClose }: ConversionDialogProps) {
  const source = conversionSource(column);
  const [options, setOptions] = useState<ConversionOptionsState>({ kind: "loading" });
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [selection, setSelection] = useState("");
  const [timezone, setTimezone] = useState("");
  const [check, setCheck] = useState<ConversionCheck>({ kind: "idle" });
  const [applying, setApplying] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  const pendingCheck = useRef<symbol | null>(null);
  const applyLocked = useRef(false);

  const selected =
    options.kind === "ready" ? options.options.find((item) => conversionTargetKey(item) === selection) : undefined;
  const needsTimezone = conversionNeedsTimezone(source, selected?.type);
  const targetReady = selected?.policy === "strict" && (!needsTimezone || timezone.trim() !== "");
  const canPreview = targetReady && !applying && check.kind !== "pending";
  const preview = check.kind === "ready" ? check.preview : undefined;
  const canApply =
    targetReady &&
    !applying &&
    preview !== undefined &&
    preview.invalidCount === 0 &&
    preview.issues.length === 0 &&
    !preview.dependencies.some((item) => item.kind === "formula" && item.blocking);

  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const signal = lifetime.current?.signal;
    let current = true;
    async function loadOptions() {
      try {
        const result = await conversions.getConversionOptions(tableId, column.id);
        if (current && !signal?.aborted)
          setOptions({ kind: "ready", options: conversionTargetOptions(source, result.targets) });
      } catch (error) {
        if (current && !signal?.aborted) setOptions({ kind: "failed", message: safeConversionMessage(error) });
      }
    }
    if (source) void loadOptions();
    return () => {
      current = false;
    };
  }, [column.id, conversions, optionsAttempt, source, tableId]);

  function reloadOptions() {
    setOptions({ kind: "loading" });
    setOptionsAttempt((attempt) => attempt + 1);
  }

  function discardCheck() {
    pendingCheck.current = null;
    setCheck({ kind: "idle" });
  }

  function selectTarget(value: string) {
    if (applyLocked.current || value === selection) return;
    discardCheck();
    setSelection(value);
    setTimezone("");
  }

  function changeTimezone(value: string) {
    if (applyLocked.current || value === timezone) return;
    discardCheck();
    setTimezone(value);
  }

  async function runPreview() {
    if (!selected || !canPreview || pendingCheck.current || applyLocked.current) return;
    const signal = lifetime.current?.signal;
    const request = Symbol();
    pendingCheck.current = request;
    setCheck({ kind: "pending" });
    const target: ConversionTarget =
      selected.type === "enum" && selected.many !== undefined
        ? { type: "enum", many: selected.many }
        : { type: selected.type };
    try {
      const result = await conversions.previewConversion(tableId, column.id, {
        target,
        ...(needsTimezone ? { timezone: timezone.trim() } : {}),
      });
      if (!signal?.aborted && pendingCheck.current === request) setCheck({ kind: "ready", preview: result });
    } catch (error) {
      if (!signal?.aborted && pendingCheck.current === request)
        setCheck({ kind: "failed", message: safeConversionMessage(error) });
    } finally {
      if (pendingCheck.current === request) pendingCheck.current = null;
    }
  }

  async function apply() {
    if (!preview || !canApply || applyLocked.current) return;
    const signal = lifetime.current?.signal;
    applyLocked.current = true;
    setApplying(true);
    discardCheck();
    try {
      await onApply(preview.previewId);
    } catch (error) {
      if (signal?.aborted) return;
      const kind = isBridgeError(error) && error.code === "conflict" ? "conflict" : "applyFailed";
      setCheck({ kind, message: safeConversionMessage(error) });
      setApplying(false);
      applyLocked.current = false;
    }
  }

  function close() {
    if (!applyLocked.current) onClose();
  }

  return {
    source,
    options,
    selection,
    selected,
    needsTimezone,
    timezone,
    check,
    preview,
    applying,
    canPreview,
    canApply,
    reloadOptions,
    selectTarget,
    changeTimezone,
    runPreview,
    apply,
    close,
  };
}

export { useConversionDialog };
export type { ConversionDialogProps };
