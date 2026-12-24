import type { DatabaseTableGrants, MutationContext, NamedView, NamedViewList, ViewsExtension } from "../bridge";
import { isBridgeError } from "../bridge/errors";

type ViewState = {
  verified?: ViewsExtension;
  list?: NamedViewList;
  draft?: NamedView;
  dirty: boolean;
  conflict: boolean;
  busy: boolean;
  error?: string;
};

type ViewOptions = {
  tableId: string;
  views: ViewsExtension | undefined;
  grants: DatabaseTableGrants | undefined;
  embedded: boolean;
  channel?: object;
};

const EMPTY: ViewState = { dirty: false, conflict: false, busy: false };

function findView(list: NamedViewList, id: string): NamedView | undefined {
  return list.common.id === id ? list.common : list.personal.find((view) => view.id === id);
}
function code(error: unknown): string | undefined {
  return isBridgeError(error) ? error.code : undefined;
}
function message(error: unknown): string {
  return isBridgeError(error) ? error.message : "";
}
function ambiguous(error: unknown): boolean {
  return !isBridgeError(error) || ["transient", "timeout", "unavailable"].includes(error.code);
}
function context(revision?: string): MutationContext {
  return {
    operationId: crypto.randomUUID(),
    issuedAt: new Date().toISOString(),
    ...(revision === undefined ? {} : { expectedRevision: revision }),
  };
}

export { EMPTY, ambiguous, code, context, findView, message };
export type { ViewOptions, ViewState };
