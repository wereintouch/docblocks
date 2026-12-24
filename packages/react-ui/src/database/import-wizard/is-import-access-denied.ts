import type { BridgeErrorCode } from "../bridge";

function isImportAccessDenied(code: BridgeErrorCode | undefined): boolean {
  return code === "not_found" || code === "forbidden";
}

export { isImportAccessDenied };
