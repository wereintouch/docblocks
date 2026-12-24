import type { ConversionDependency, FilterInput, NamedView } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import type { MemoryBridgeCore } from "../core";
import { randomKeyBytes } from "../cursor";
import type { MemoryReversal } from "../history";
import { deepEqual } from "../utils";
import { getViewStore } from "./for-core";

type Filter = FilterInput;
interface Repair {
  id: string;
  before: Filter;
  after: Filter;
}

function prune(filter: Filter, columnId: string): Filter {
  const groups = filter.groups?.flatMap((group) => {
    const result = prune(group, columnId);
    return !deepEqual(result, group) && result.conditions.length === 0 && !result.groups?.length ? [] : [result];
  });
  return {
    ...filter,
    conditions: filter.conditions.filter((condition) => condition.columnId !== columnId),
    ...(filter.groups == null ? {} : { groups }),
  };
}

function viewDependencies(core: MemoryBridgeCore, tableId: string, columnId: string, caller?: string) {
  const dependencies: ConversionDependency[] = [];
  for (const {
    ownerId,
    view: { scope, config },
  } of getViewStore(core).entries(tableId)) {
    if (ownerId !== undefined && ownerId !== caller) continue;
    if (!deepEqual(config.filter, prune(config.filter, columnId))) dependencies.push({ kind: "filter", scope });
    if (config.board.groupColumnId === columnId) dependencies.push({ kind: "board", scope });
  }
  return dependencies;
}

function revision(): string {
  return `repair-${Array.from(randomKeyBytes(), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function apply(
  store: ReturnType<typeof getViewStore>,
  tableId: string,
  changes: { view: NamedView; filter: Filter }[]
): void {
  for (const { view, filter } of changes) {
    store.replace(tableId, { ...view, revision: revision(), config: { ...view.config, filter } });
  }
}

function repairFilters(core: MemoryBridgeCore, tableId: string, columnId: string): Repair[] {
  const store = getViewStore(core);
  const changes = store
    .entries(tableId)
    .map(({ view }) => ({ view, filter: prune(view.config.filter, columnId) }))
    .filter(({ view, filter }) => !deepEqual(view.config.filter, filter));
  const repairs = changes.map(({ view, filter }) => ({ id: view.id, before: view.config.filter, after: filter }));
  apply(store, tableId, changes);
  return repairs;
}

function reverseFilters(
  core: MemoryBridgeCore,
  tableId: string,
  columnId: string,
  repairs: Repair[],
  reverse: MemoryReversal
): MemoryReversal {
  return (table) => {
    const store = getViewStore(core);
    const views = store.entries(tableId).map(({ view }) => view);
    const changes: { view: NamedView; filter: Filter }[] = [];
    for (const repair of repairs) {
      const view = views.find(({ id }) => id === repair.id);
      if (view === undefined || !deepEqual(view.config.filter, repair.after)) {
        throw new BridgeError("conflict", "A saved filter has changed since the operation.", {
          details: { reason: "inverse_precondition_failed" },
        });
      }
      changes.push({ view, filter: repair.before });
    }
    for (const view of views) {
      if (repairs.some(({ id }) => id === view.id)) continue;
      const filter = prune(view.config.filter, columnId);
      if (!deepEqual(view.config.filter, filter)) changes.push({ view, filter });
    }
    const result = reverse(table);
    if (typeof result === "function") return result;
    const next = changes.map(({ view, filter }) => ({ id: view.id, before: view.config.filter, after: filter }));
    apply(store, tableId, changes);
    return { ...result, next: reverseFilters(core, tableId, columnId, next, result.next) };
  };
}

export { repairFilters, reverseFilters, viewDependencies };
