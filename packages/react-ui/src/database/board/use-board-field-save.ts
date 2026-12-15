import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { BridgeColumn } from "../bridge";
import { fieldDraft, parseFieldValue } from "./board-field-value";

interface Options {
  column: BridgeColumn;
  value: unknown;
  revision: string | undefined;
  toggle?: boolean;
  unavailable: boolean;
  approval?: AbortSignal;
  onSave: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
}

function useBoardFieldSave({ column, value, revision, toggle, unavailable, approval, onSave }: Options) {
  const blocked = useRef(unavailable);
  useLayoutEffect(() => {
    blocked.current = unavailable;
    return () => {
      blocked.current = true;
    };
  }, [unavailable]);
  const initialSelected = Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : typeof value === "string"
      ? [value]
      : [];
  const [draft, setDraftState] = useState(() => (toggle ? String(value !== true) : fieldDraft(column, value)));
  const [selected, setSelectedState] = useState(initialSelected);
  const [error, setError] = useState(false);
  const current = useRef({ draft, selected });
  const saved = useRef(
    JSON.stringify(
      column.refKind !== undefined
        ? column.refMany
          ? initialSelected
          : (initialSelected[0] ?? null)
        : parseFieldValue(column, fieldDraft(column, value))
    )
  );
  const rev = useRef<string | undefined>(revision);
  const rejected = useRef<string | undefined>(undefined);
  const pending = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    if (pending.current) return pending.current.then(flush);
    const parsed =
      column.refKind !== undefined
        ? {
            ok: true as const,
            value: column.refMany ? current.current.selected : (current.current.selected[0] ?? null),
          }
        : parseFieldValue(column, current.current.draft);
    if (!parsed.ok) {
      setError(true);
      return Promise.resolve(false);
    }
    const key = JSON.stringify(column.refKind !== undefined ? parsed.value : parsed);
    if (key === saved.current) {
      setError(false);
      return Promise.resolve(true);
    }
    // Never replay a rejected operation on blur or close. A corrected draft is a new edit with the same CAS pin.
    if (key === rejected.current) return Promise.resolve(false);
    if (blocked.current || approval?.aborted) return Promise.resolve(false);
    if (rev.current === undefined) {
      setError(true);
      return Promise.resolve(false);
    }
    const request = onSave(column.id, parsed.value, rev.current)
      .then(
        (next) => {
          rejected.current = undefined;
          saved.current = key;
          rev.current = next;
          setError(false);
        },
        () => {
          rejected.current = key;
          setError(true);
        }
      )
      .finally(() => {
        pending.current = null;
      });
    pending.current = request;
    // A newer draft may already be waiting even if the submitted value was rejected.
    return request.then(flush);
  }
  function schedule() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush();
    }, 3000);
  }
  function setDraft(next: string) {
    current.current.draft = next;
    setDraftState(next);
    schedule();
  }
  function setSelected(next: string[]) {
    current.current.selected = next;
    setSelectedState(next);
    schedule();
  }
  useEffect(() => {
    if (toggle) schedule();
    return () => clearTimeout(timer.current);
  }, []);
  return { draft, selected, error, setDraft, setSelected, flush };
}

export { useBoardFieldSave };
