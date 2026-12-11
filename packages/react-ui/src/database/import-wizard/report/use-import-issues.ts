import { useLayoutEffect, useRef, useState } from "react";

import { isBridgeError } from "../../bridge";
import type { ImportIssuesPage, ImportJobsExtension } from "../../bridge";
import { isImportAccessDenied } from "../is-import-access-denied";

type IssueReadError = "failed" | "expired" | "denied";

interface IssueReadState {
  page: ImportIssuesPage | null;
  cursors: readonly (string | undefined)[];
  loading: boolean;
  error: IssueReadError | null;
}

const INITIAL_ISSUES: IssueReadState = { page: null, cursors: [], loading: false, error: null };

function useImportIssues(imports: ImportJobsExtension, jobId: string, onAccessDenied?: () => void) {
  const [state, setState] = useState(INITIAL_ISSUES);
  const request = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    return () => {
      request.current = null;
    };
  }, []);

  async function loadPage(cursors: IssueReadState["cursors"]) {
    if (request.current !== null || state.error === "denied") return;
    const token = Symbol();
    request.current = token;
    setState({ ...state, loading: true, error: null });
    try {
      const cursor = cursors.at(-1);
      const page = await (cursor === undefined
        ? imports.readImportIssues(jobId)
        : imports.readImportIssues(jobId, cursor));
      if (request.current === token) setState({ page, cursors, loading: false, error: null });
    } catch (error) {
      if (request.current !== token) return;
      const code = isBridgeError(error) ? error.code : undefined;
      if (isImportAccessDenied(code)) {
        setState({ ...INITIAL_ISSUES, error: "denied" });
        onAccessDenied?.();
      } else if (code === "cursor_expired") {
        setState({ ...INITIAL_ISSUES, error: "expired" });
      } else {
        setState({ ...state, loading: false, error: "failed" });
      }
    } finally {
      if (request.current === token) request.current = null;
    }
  }

  const loadFirst = () => loadPage([undefined]);
  const loadPrevious = () => {
    if (state.cursors.length > 1) return loadPage(state.cursors.slice(0, -1));
  };
  const loadNext = () => {
    const cursor = state.page?.nextCursor;
    if (cursor != null) return loadPage([...state.cursors, cursor]);
  };

  return { ...state, loadFirst, loadPrevious, loadNext };
}

export { useImportIssues };
