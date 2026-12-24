import { useLayoutEffect, useMemo, useState } from "react";

import { useDocblocksI18n } from "../../i18n";
import { BridgeError, toBridgeError } from "../bridge";
import type { DatabaseBridge, HistoryExtension } from "../bridge";
import type { TableHistory } from "./history";
import { type RunReversible, reversibleOperation } from "./reversible-operation";

interface ReversibleOptions {
  bridge: DatabaseBridge;
  tableId: string;
  history: TableHistory;
  extension?: HistoryExtension;
  refresh(): void;
  noteError(error: unknown): void;
}

function useReversibleEdits({ bridge, tableId, history, extension, refresh, noteError }: ReversibleOptions) {
  const i18n = useDocblocksI18n();
  const scope = useMemo(
    () => ({ live: false, resume: undefined as (() => void) | undefined }),
    [bridge, tableId, extension]
  );
  const [waiting, setWaiting] = useState<typeof scope>();
  useLayoutEffect(() => {
    scope.live = true;
    return () => {
      scope.live = false;
      scope.resume?.();
    };
  }, [scope]);
  if (!extension) return {};
  const check = () => {
    if (!scope.live) throw new BridgeError("forbidden", i18n.t("database:history.inactive"));
  };
  const waitForRetry = () =>
    new Promise<void>((resolve) => {
      scope.resume = () => {
        scope.resume = undefined;
        if (scope.live) setWaiting(undefined);
        resolve();
      };
      setWaiting(scope);
    });
  const run: RunReversible = async (label, write, transition, confirmed) => {
    const expired = i18n.t("database:history.expired");
    const unknown = i18n.t("database:history.unknown");
    const terminal = (code: "operation_unknown" | "idempotency_expired") =>
      new BridgeError(code, code === "idempotency_expired" ? i18n.t("database:history.stale") : unknown);
    let committed = false;
    const settle = (finish: ((ok: boolean) => void) | undefined, ok: boolean) => {
      try {
        finish?.(ok);
      } catch (error) {
        // A host view callback cannot roll back a confirmed bridge mutation.
        if (scope.live) noteError(error);
      }
    };
    try {
      await history.exclusive(async () => {
        const record = history.captureUndoRecorder();
        const reverse = await reversibleOperation(
          { bridge, tableId, extension, check, waitForRetry, expired, unknown },
          write,
          () => {
            const finish = transition?.beginReverse();
            return (ok) => settle(finish, ok);
          },
          confirmed
        );
        committed = true;
        const step = () =>
          history.exclusive(async () => {
            check();
            try {
              await reverse();
            } catch (error) {
              const failure = toBridgeError(error);
              if (failure.details?.reason === "inverse_expired")
                throw new BridgeError("conflict", expired, { details: failure.details });
              if (failure.code === "operation_unknown" || failure.code === "idempotency_expired") {
                throw terminal(failure.code);
              }
              throw failure;
            }
          }, true);
        record({ label, inverse: step, forward: step }, bridge, tableId);
      }, false);
    } catch (error) {
      const failure = toBridgeError(error);
      if (scope.live && (failure.code === "operation_unknown" || failure.code === "idempotency_expired")) {
        history.reset();
        const lost = terminal(failure.code);
        noteError(lost);
        refresh();
        throw lost;
      }
      throw failure;
    } finally {
      settle(transition, committed);
    }
  };
  return { run, busy: history.busy, checkStatus: waiting === scope ? scope.resume : undefined };
}

export { useReversibleEdits };
