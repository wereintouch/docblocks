import { useLayoutEffect, useMemo, useRef } from "react";

import type { DatabaseBridge, DatabaseProjection } from "../bridge";
import { projectedOperations } from "./projected-operations";

/** A view change replaces the watch, not the table session. Hold replies
 * from requests already sent until that watch confirms the same projection. */
function createReadiness() {
  const pending = new Set<() => void>();
  return {
    retryHorizonSeconds: Infinity,
    supportsSummaries: false,
    rebaselining: false,
    confirmed: false,
    recovery: 0,
    mounted: false,
    wait() {
      return new Promise<void>((resolve) => pending.add(resolve));
    },
    settle(confirmed: boolean) {
      this.confirmed = confirmed;
      for (const resolve of pending) resolve();
      pending.clear();
    },
  };
}

type TableReadiness = ReturnType<typeof createReadiness>;

function useTableScope(source: DatabaseBridge, tableId: string, expected?: DatabaseProjection) {
  const sessionGenRef = useRef(0);
  const streamAliveRef = useRef(true);
  const identity = useMemo(() => ({ source, tableId }), [source, tableId]);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const sameIdentity = () => identityRef.current === identity;
  const readiness = useMemo(createReadiness, [identity]);
  useLayoutEffect(() => {
    readiness.mounted = true;
    return () => {
      readiness.mounted = false;
      readiness.settle(false);
    };
  }, [readiness]);
  const epoch = sessionGenRef.current;
  const bridge = useMemo(
    () => (expected ? projectedOperations(source, readiness, () => sessionGenRef.current === epoch) : source),
    [expected, source, readiness, epoch]
  );
  const captureTail = () => {
    const generation = sessionGenRef.current;
    return () =>
      sameIdentity() &&
      streamAliveRef.current &&
      sessionGenRef.current === generation &&
      (!expected || readiness.confirmed);
  };
  return { bridge, identity, sameIdentity, captureTail, sessionGenRef, streamAliveRef, readiness };
}

export { useTableScope };
export type { TableReadiness };
