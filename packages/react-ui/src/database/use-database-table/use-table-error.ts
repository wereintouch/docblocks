import { useRef, useState } from "react";

import { type BridgeErrorCode, toBridgeError } from "../bridge";
import { errorCodeOf } from "./utils";

function useTableError() {
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<BridgeErrorCode | null>(null);
  const errorRef = useRef(0);

  const noteError = (operationError: unknown) => {
    errorRef.current++;
    setError(toBridgeError(operationError).message);
    setErrorCode(errorCodeOf(operationError));
  };

  const clearError = () => {
    errorRef.current++;
    setError(null);
    setErrorCode(null);
  };

  return { error, setError, errorCode, setErrorCode, errorRef, noteError, clearError };
}

export { useTableError };
