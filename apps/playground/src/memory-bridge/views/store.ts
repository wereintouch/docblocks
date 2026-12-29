import type { MutationContext, NamedView, NamedViewConfig, ViewsExtension } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import type { MemoryBridgeCore } from "../core";
import { clone } from "../utils";
import type { ViewEntry, ViewSessionOptions, ViewWatch } from "./models";
import { pruneViewSummaries } from "./summaries";
import { validateViewConfig } from "./validation";

function defaultConfig(): NamedViewConfig {
  return {
    kind: "grid",
    filter: { logic: "and", conditions: [] },
    sort: [],
    grid: {},
    board: { groupColumnId: null, titleColumnId: null, fieldIds: [], laneOrder: [], hiddenLanes: [] },
  };
}

function denied(): never {
  throw new BridgeError("forbidden", "Permission denied.", { details: { reason: "permission_denied" } });
}

function missing(): never {
  throw new BridgeError("not_found", "View not found.");
}

function validateName(name: unknown): void {
  if (typeof name !== "string" || name.trim() === "") {
    throw new BridgeError("validation", "The view name must be non-empty.");
  }
}

function revisionCheck(expected: string, ctx: MutationContext, actual: string): void {
  if (ctx.expectedRevision !== undefined && ctx.expectedRevision !== expected) {
    throw new BridgeError("validation", "Revision mismatch.", { details: { reason: "revision_mismatch" } });
  }
  if (expected !== actual) throw new BridgeError("conflict", "View revision is stale.");
}

function buildViewStore(core: MemoryBridgeCore) {
  const views = new Map<string, ViewEntry[]>();
  const watches = new Map<string, Set<ViewWatch>>();
  const last = new Map<string, string>();
  const migrated = new Set<string>();
  const privateOps = new Map<string, { fingerprint: string; result: unknown; committedAt: number }>();
  let counter = 0;
  const key = (tableId: string, ownerId: string) => JSON.stringify([tableId, ownerId]);
  const id = () => `view-${++counter}`;
  const revision = () => `view-rev-${++counter}`;

  function ensureEntries(tableId: string): ViewEntry[] {
    const { columns } = core.tableOf(tableId);
    let found = views.get(tableId);
    if (!found) {
      found = [{ view: { id: id(), scope: "common", name: "Default", revision: revision(), config: defaultConfig() } }];
      views.set(tableId, found);
    }
    for (const entry of found) {
      const config = pruneViewSummaries(entry.view.config, columns);
      if (config !== entry.view.config) entry.view = { ...entry.view, config, revision: revision() };
    }
    return found;
  }

  function storedConfig(tableId: string, config: NamedViewConfig): NamedViewConfig {
    return clone(pruneViewSummaries(config, core.tableOf(tableId).columns));
  }

  function entries(tableId: string): ViewEntry[] {
    return clone(ensureEntries(tableId));
  }

  function replace(tableId: string, view: NamedView): void {
    const list = ensureEntries(tableId);
    const index = list.findIndex((entry) => entry.view.id === view.id);
    if (index < 0) missing();
    list[index] = { ...list[index], view: clone(view) };
  }

  function session(options: ViewSessionOptions): ViewsExtension {
    const { ownerId, sessionId, grants } = options;
    function access(tableId: string): void {
      if (!grants.read) denied();
      core.tableOf(tableId);
    }
    function list(tableId: string): ViewEntry[] {
      access(tableId);
      const migrationKey = key(tableId, ownerId);
      if (!migrated.has(migrationKey)) {
        if (options.legacyPreferences !== undefined && Object.keys(options.legacyPreferences).length > 0) {
          const legacy = { ...defaultConfig(), ...options.legacyPreferences };
          validateViewConfig(legacy);
          const config = storedConfig(tableId, legacy);
          ensureEntries(tableId).push({
            ownerId,
            view: { id: id(), scope: "personal", name: "My view", revision: revision(), config },
          });
        }
        migrated.add(migrationKey);
      }
      return ensureEntries(tableId);
    }
    function find(tableId: string, viewId: string): ViewEntry {
      return (
        list(tableId).find(
          (entry) => entry.view.id === viewId && (entry.ownerId === undefined || entry.ownerId === ownerId)
        ) ?? missing()
      );
    }
    function notify(tableId: string): void {
      for (const watch of watches.get(tableId) ?? []) {
        if (watch.ownerId === ownerId && watch.sessionId !== sessionId && watch.grants.read) {
          try {
            watch.observer.onInvalidate();
          } catch {
            // Observer failures do not affect committed mutations or other observers.
          }
        }
      }
    }
    function privateMutation<T>(ctx: MutationContext, body: unknown, run: () => T, tableId?: string): T {
      const operationKey = key(ownerId, ctx.operationId);
      const fingerprint = core.fingerprintOf("private-view", { body });
      const previous = privateOps.get(operationKey);
      if (previous) {
        if (Date.now() - previous.committedAt > core.operationRetentionMs)
          throw new BridgeError("idempotency_expired", "Operation expired.");
        if (previous.fingerprint !== fingerprint)
          throw new BridgeError("idempotency_conflict", "Operation body differs.");
        return clone(previous.result) as T;
      }
      const result = run();
      privateOps.set(operationKey, { fingerprint, result: clone(result), committedAt: Date.now() });
      if (tableId !== undefined) notify(tableId);
      return result;
    }
    return {
      async listViews(tableId) {
        const all = list(tableId);
        const common = all.find((entry) => entry.view.scope === "common")!.view as NamedView<"common">;
        const personal = all
          .filter((entry) => entry.ownerId === ownerId)
          .map((entry) => entry.view as NamedView<"personal">);
        const selected = last.get(key(tableId, ownerId));
        return clone({
          common,
          personal,
          lastPersonalOrCommonId: personal.some((view) => view.id === selected) ? selected! : common.id,
        });
      },
      async createView(tableId, input, ctx) {
        access(tableId);
        if (!grants.managePersonalViews) denied();
        validateName(input?.name);
        validateViewConfig(input?.config);
        const result = privateMutation(
          ctx,
          { kind: "create", tableId, input },
          () => {
            const all = list(tableId);
            const view: NamedView<"personal"> = {
              id: id(),
              scope: "personal",
              name: input.name,
              revision: revision(),
              config: storedConfig(tableId, input.config),
            };
            all.push({ ownerId, view });
            return view;
          },
          tableId
        );
        return clone(result);
      },
      async saveView(tableId, viewId, input, ctx) {
        access(tableId);
        const body = { kind: "save", tableId, viewId, input, expectedRevision: ctx.expectedRevision };
        if (privateOps.has(key(ownerId, ctx.operationId))) {
          if (!grants.managePersonalViews) denied();
          return privateMutation<NamedView>(ctx, body, () => missing());
        }
        validateName(input?.name);
        validateViewConfig(input?.config);
        const entry = find(tableId, viewId);
        const save = () => {
          revisionCheck(input.expectedRevision, ctx, entry.view.revision);
          const config = storedConfig(tableId, input.config);
          const view = { ...entry.view, name: input.name, config, revision: revision() };
          replace(tableId, view);
          return view;
        };
        if (entry.view.scope === "common") {
          if (!grants.saveCommonView) denied();
          const fingerprint = core.fingerprintOf("saveCommonView", {
            tableId,
            viewId,
            input,
            expectedRevision: ctx.expectedRevision,
          });
          return core.idempotent(ctx, fingerprint, (stage) => {
            return stage(core.tableOf(tableId), save(), {}, [], true, true, sessionId);
          }).result;
        }
        if (!grants.managePersonalViews) denied();
        const result = privateMutation(ctx, body, save, tableId);
        return clone(result);
      },
      async deleteView(tableId, viewId, input, ctx) {
        access(tableId);
        if (!grants.managePersonalViews) denied();
        const result = privateMutation(
          ctx,
          { kind: "delete", tableId, viewId, input, expectedRevision: ctx.expectedRevision },
          () => {
            const entry = find(tableId, viewId);
            if (entry.view.scope === "common")
              throw new BridgeError("validation", "The common view cannot be deleted.");
            revisionCheck(input.expectedRevision, ctx, entry.view.revision);
            const all = views.get(tableId)!;
            all.splice(
              all.findIndex((item) => item.view.id === viewId),
              1
            );
            return { id: viewId };
          },
          tableId
        );
        return result;
      },
      async setLastView(tableId, viewId, ctx) {
        access(tableId);
        privateMutation(
          ctx,
          { kind: "last", tableId, viewId },
          () => {
            find(tableId, viewId);
            last.set(key(tableId, ownerId), viewId);
            return null;
          },
          tableId
        );
      },
      async subscribePersonal(tableId, observer) {
        access(tableId);
        let set = watches.get(tableId);
        if (!set) {
          set = new Set();
          watches.set(tableId, set);
        }
        const watch = { ownerId, sessionId, grants, observer };
        set.add(watch);
        return {
          unsubscribe() {
            set.delete(watch);
          },
        };
      },
    };
  }
  function reconnect(sessionId: string): void {
    for (const set of watches.values()) {
      for (const watch of set) {
        if (watch.sessionId === sessionId && watch.grants.read) {
          try {
            watch.observer.onReconnect();
          } catch {
            // Observer failures do not prevent delivery to other observers.
          }
        }
      }
    }
  }
  return { session, entries, replace, reconnect };
}

export { buildViewStore };
