import { useLayoutEffect, useRef, useState } from "react";

import { isBridgeError } from "../../bridge";
import type { ImportJobsExtension, ImportPreview, ImportSettings, StagedImport } from "../../bridge";
import { isImportAccessDenied } from "../is-import-access-denied";
import { checkImportSettings } from "./utils";

interface SetupDraft {
  source: StagedImport;
  settings: ImportSettings;
  lastPreview: ImportPreview | null;
  verifiedAt: number | null;
}

type SetupStatus =
  | { kind: "idle" | "staging" | "checking" | "dirty" | "ready" | "started" }
  | { kind: "stageFailed" | "previewFailed"; detail?: string };

function importErrorMessage(error: unknown) {
  return isBridgeError(error) && typeof error.message === "string" ? error.message : undefined;
}

function useImportSetup(
  imports: ImportJobsExtension,
  onStart: (previewId: string, name: string) => void,
  isSetupCurrent: () => boolean,
  onAccessDenied: () => void
) {
  const [draft, setDraft] = useState<SetupDraft | null>(null);
  const [status, setStatus] = useState<SetupStatus>({ kind: "idle" });
  const [name, setName] = useState("");
  const [file, setFile] = useState<Pick<File, "name" | "size"> | null>(null);
  const generation = useRef(0);
  const started = useRef(false);

  // The bridge does not accept abort signals. Invalidate continuations before they can issue a follow-up read.
  useLayoutEffect(
    () => () => {
      generation.current += 1;
    },
    []
  );

  function isCurrentRequest(request: number): boolean {
    // The session can be invalidated before React commits the setup's unmount.
    return generation.current === request && isSetupCurrent();
  }

  function stopOnAccessDenial(error: unknown): boolean {
    if (!isBridgeError(error) || !isImportAccessDenied(error.code)) return false;
    generation.current += 1;
    onAccessDenied();
    return true;
  }

  async function previewDraft(request: number, next: SetupDraft) {
    if (!isCurrentRequest(request)) return;
    setDraft({ ...next, verifiedAt: null });
    setStatus({ kind: "checking" });
    try {
      const lastPreview = await imports.previewImport(next.source.sourceId, next.settings);
      if (!isCurrentRequest(request)) return;
      setDraft({ ...next, lastPreview, verifiedAt: request });
      setStatus({ kind: "ready" });
    } catch (error) {
      if (!isCurrentRequest(request) || stopOnAccessDenial(error)) return;
      setStatus({ kind: "previewFailed", detail: importErrorMessage(error) });
    }
  }

  async function stageFile(file: File) {
    if (started.current || !isSetupCurrent()) return;
    const request = ++generation.current;
    setDraft(null);
    setStatus({ kind: "staging" });
    setFile({ name: file.name, size: file.size });
    setName(file.name.replace(/\.[^.]+$/, "") || file.name);
    let source: StagedImport;
    try {
      source = await imports.stageImport(file, crypto.randomUUID());
    } catch (error) {
      if (!isCurrentRequest(request) || stopOnAccessDenial(error)) return;
      setStatus({ kind: "stageFailed", detail: importErrorMessage(error) });
      return;
    }
    await previewDraft(request, { source, settings: source.defaults, lastPreview: null, verifiedAt: null });
  }

  function editSettings(settings: ImportSettings) {
    if (draft === null || started.current) return;
    generation.current += 1;
    const lastPreview =
      settings.format === "xlsx" && settings.sheet !== draft.lastPreview?.sheet?.id ? null : draft.lastPreview;
    setDraft({ ...draft, settings, lastPreview, verifiedAt: null });
    setStatus({ kind: "dirty" });
  }

  const invalid = draft && checkImportSettings(draft.settings);
  const preview = status.kind === "ready" ? draft?.lastPreview : null;

  async function refreshPreview() {
    if (draft === null || invalid || status.kind === "checking" || started.current) return;
    await previewDraft(++generation.current, draft);
  }

  function start() {
    if (!preview || !name.trim() || started.current || draft?.verifiedAt == null || !isCurrentRequest(draft.verifiedAt))
      return;
    started.current = true;
    setStatus({ kind: "started" });
    onStart(preview.previewId, name.trim());
  }

  return { draft, invalid, name, file, setName, status, preview, stageFile, editSettings, refreshPreview, start };
}

export { useImportSetup };
