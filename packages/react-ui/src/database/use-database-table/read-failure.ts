import type { RefCell } from "./models";

interface ReadFailureState {
  errorRef: RefCell<number>;
  readFailureRef: RefCell<{ version: number; cursor: string | null } | null>;
  setError: (error: string | null) => void;
  setErrorCode: (code: null) => void;
}

function recoverReadFailure(state: ReadFailureState, startedAt: number, cursor: string | null): void {
  const failure = state.readFailureRef.current;
  if (failure === null || failure.version > startedAt || (cursor !== null && failure.cursor !== cursor)) return;
  state.readFailureRef.current = null;
  if (state.errorRef.current !== failure.version) return;
  state.errorRef.current++;
  state.setError(null);
  state.setErrorCode(null);
}

export { recoverReadFailure };
