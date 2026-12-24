import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { useEditorContext } from "../../editor-provider";
import type { PendingPick } from "./use-slash-pickers";

function useUploadSession(pending: RefObject<PendingPick | null>): {
  capture: () => number;
  isCurrent: (token: number) => boolean;
} {
  const { doc, store, viewMode } = useEditorContext();
  const session = useRef({ version: 0, viewMode });
  useLayoutEffect(() => {
    session.current = { version: session.current.version + 1, viewMode };
    if (viewMode) {
      pending.current = null;
      store.getState().setFileUpload(null);
    }
    return () => {
      session.current.version += 1;
    };
  }, [doc, pending, store, viewMode]);
  return {
    capture: () => session.current.version,
    isCurrent: (token) => !session.current.viewMode && session.current.version === token,
  };
}

export { useUploadSession };
