import { useLayoutEffect, useRef } from "react";

// Memoized cells dispatch to the latest committed bridge, permissions and pointer
// sessions. Values that affect rendering (including action availability) stay in props.
function useGridActions<T>(actions: T) {
  const latest = useRef<T | null>(null);
  useLayoutEffect(() => {
    latest.current = actions;
    return () => {
      latest.current = null;
    };
  });
  return latest;
}

export { useGridActions };
