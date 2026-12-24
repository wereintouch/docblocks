import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

import type { GridBodyProps } from "./models";

type GridViewChangeContext = Pick<GridBodyProps, "blockId" | "bridge" | "tableId" | "readOnly" | "onViewChange">;

/** A view patch can only be persisted by the editable grid session that issued it. */
function useGridViewChange({ blockId, bridge, tableId, readOnly, onViewChange }: GridViewChangeContext) {
  const session = useMemo(() => ({ blockId, bridge, tableId, readOnly }), [blockId, bridge, tableId, readOnly]);
  const activeSessionRef = useRef<typeof session | null>(null);
  const persistRef = useRef(onViewChange);

  useLayoutEffect(() => {
    persistRef.current = onViewChange;
  }, [onViewChange]);
  useLayoutEffect(() => {
    activeSessionRef.current = session;
    return () => {
      activeSessionRef.current = null;
    };
  }, [session]);

  return useCallback<GridBodyProps["onViewChange"]>(
    (patch) => {
      if (activeSessionRef.current === session && !session.readOnly) persistRef.current(patch);
    },
    [session]
  );
}

export { useGridViewChange };
