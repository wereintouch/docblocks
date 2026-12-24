import type { DatabaseFilterPayload } from "docblocks-core";

import { deepEqual } from "../../state";

type Filter = DatabaseFilterPayload;
type Predicate = Filter["conditions"][number];

interface GroupEvidence {
  logic: Filter["logic"];
  keys: string[];
}

interface PredicateObservation {
  evidence: GroupEvidence;
  allEvidence: GroupEvidence;
  fingerprint: string;
  counts: Map<string, number>;
  groups: PredicateObservation[];
}

interface AtIndex<T> {
  index: number;
  value: T;
}

interface PredicateDelta {
  logic: Filter["logic"];
  remainingLogic: Filter["logic"];
  remainingKeys: string[];
  conditions: AtIndex<Predicate>[];
  dropped: AtIndex<Filter>[];
  nested: { evidence: GroupEvidence; removal: PredicateDelta }[];
}

interface PredicateRemoval {
  before: Filter;
  after: Filter;
  delta: PredicateDelta;
}

function predicateKey({ columnId, op, value }: Predicate) {
  return JSON.stringify([columnId, op, value]);
}

function targetKeys(filter: Filter, columnId: string) {
  return filter.conditions.filter((predicate) => predicate.columnId === columnId).map(predicateKey);
}

function keyCounts(keys: string[]) {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

function groupEvidence(group: Filter, columnId: string, target: boolean): GroupEvidence {
  const keys: string[] = [];
  const visit = (filter: Filter, parent: string) => {
    const path = `${parent}/${filter.logic}`;
    for (const predicate of filter.conditions) {
      if ((predicate.columnId === columnId) === target) keys.push(`${path}:${predicateKey(predicate)}`);
    }
    filter.groups?.forEach((child) => visit(child, path));
  };
  visit(group, "");
  return { logic: group.logic, keys };
}

function candidateEvidence(group: Filter, columnId: string) {
  const nonTarget = groupEvidence(group, columnId, false);
  const target = groupEvidence(group, columnId, true);
  // Predicate counts track edits separately from identifying a target-only group.
  return {
    evidence: nonTarget.keys.length ? nonTarget : { logic: group.logic, keys: [...new Set(target.keys)] },
    allEvidence: { logic: group.logic, keys: [...nonTarget.keys, ...target.keys] },
  };
}

function groupMatches(anchor: GroupEvidence, group: GroupEvidence) {
  if (anchor.logic !== group.logic || !anchor.keys.length) return false;
  const keys = keyCounts(group.keys);
  for (const key of anchor.keys) {
    const count = keys.get(key) ?? 0;
    if (!count) return false;
    keys.set(key, count - 1);
  }
  return true;
}

/** Group positions are not identities. Match only evidence with a single candidate on both sides. */
function matchGroupEvidence(anchors: GroupEvidence[], groups: GroupEvidence[]) {
  const claims = groups.map(() => 0);
  const matches = anchors.map((anchor) =>
    groups.flatMap((group, index) => {
      if (!groupMatches(anchor, group)) return [];
      claims[index] = (claims[index] ?? 0) + 1;
      return [index];
    })
  );
  return matches.map(([index, another]) =>
    index !== undefined && another === undefined && claims[index] === 1 ? index : undefined
  );
}

function snapshotPredicates(filter: Filter, columnId: string): PredicateObservation {
  const groups = (filter.groups ?? []).map((group) => snapshotPredicates(group, columnId));
  return {
    ...candidateEvidence(filter, columnId),
    fingerprint: `[${JSON.stringify(filter.logic)},${JSON.stringify(filter.conditions.map(predicateKey))},[${groups.map((group) => group.fingerprint).join(",")}]]`,
    counts: keyCounts(targetKeys(filter, columnId)),
    groups,
  };
}

/** Observed eligibility shrinks when an old predicate disappears, even if it is later re-added. */
function narrowPredicates(
  before: PredicateObservation | undefined,
  current: PredicateObservation
): PredicateObservation {
  const groups = before?.groups ?? [];
  const unchanged =
    groups.length === current.groups.length &&
    groups.every((group, index) => group.fingerprint === current.groups[index]?.fingerprint);
  const matches = unchanged
    ? groups.map((_, index) => index)
    : matchGroupEvidence(
        groups.map((group) => group.evidence),
        current.groups.map((group) => group.allEvidence)
      );
  const counts = new Map<string, number>();
  if (before?.evidence.logic === current.evidence.logic) {
    for (const [key, count] of current.counts) {
      const remaining = Math.min(before.counts.get(key) ?? 0, count);
      if (remaining > 0) counts.set(key, remaining);
    }
  }
  return {
    ...current,
    counts,
    groups: current.groups.map((group, index) => narrowPredicates(groups[matches.indexOf(index)], group)),
  };
}

function observePredicates(filter: Filter, columnId: string, before?: PredicateObservation) {
  const snapshot = snapshotPredicates(filter, columnId);
  return before ? narrowPredicates(before, snapshot) : snapshot;
}

function prunePredicateDelta(
  current: Filter,
  columnId: string,
  observed: PredicateObservation
): { filter: Filter; removal?: PredicateDelta } {
  const counts = new Map(observed.counts);
  const removed: AtIndex<Predicate>[] = [];
  const conditions = current.conditions.filter((predicate, index) => {
    const key = predicateKey(predicate);
    const count = counts.get(key) ?? 0;
    if (!count) return true;
    counts.set(key, count - 1);
    removed.push({ index, value: predicate });
    return false;
  });
  const dropped: AtIndex<Filter>[] = [];
  const survivors: { filter: Filter; removal?: PredicateDelta }[] = [];
  current.groups?.forEach((group, index) => {
    const child = observed.groups[index];
    const result = child ? prunePredicateDelta(group, columnId, child) : { filter: group };
    if (result.removal && !result.filter.conditions.length && !result.filter.groups?.length) {
      dropped.push({ index, value: group });
    } else survivors.push(result);
  });
  if (!removed.length && !dropped.length && !survivors.some(({ removal }) => removal)) return { filter: current };

  const groups = survivors.map(({ filter }) => filter);
  const evidence = groups.map((group) => candidateEvidence(group, columnId));
  const nested = survivors.flatMap(({ removal }, index) => {
    const anchor = evidence[index]!.evidence;
    return removal && evidence.filter(({ allEvidence }) => groupMatches(anchor, allEvidence)).length === 1
      ? [{ evidence: anchor, removal }]
      : [];
  });
  const logic = conditions.length || groups.length ? current.logic : "and";
  return {
    filter: { logic, conditions, ...(groups.length ? { groups } : {}) },
    removal: {
      logic: current.logic,
      remainingLogic: logic,
      remainingKeys: targetKeys({ logic, conditions }, columnId),
      conditions: removed,
      dropped,
      nested,
    },
  };
}

function prunePredicates(current: Filter, columnId: string, observed: PredicateObservation) {
  const { filter, removal: delta } = prunePredicateDelta(current, columnId, observed);
  return { filter, removal: delta && { before: structuredClone(current), after: structuredClone(filter), delta } };
}

function insertRemoved<T>(current: T[], removed: AtIndex<T>[]): T[] {
  const next = [...current];
  for (const { index, value } of removed) next.splice(index, 0, value);
  return next;
}

function restorePredicateDelta(current: Filter, columnId: string, removal: PredicateDelta): Filter {
  if (current.logic !== removal.remainingLogic) return current;
  if (current.logic !== removal.logic && (current.conditions.length || current.groups?.length)) return current;

  const keys = targetKeys(current, columnId).sort();
  const restorable = JSON.stringify(keys) === JSON.stringify([...removal.remainingKeys].sort());
  const conditions =
    restorable && removal.conditions.length
      ? insertRemoved(current.conditions, removal.conditions)
      : current.conditions;
  const currentGroups = current.groups ?? [];
  const matches = matchGroupEvidence(
    removal.nested.map(({ evidence }) => evidence),
    currentGroups.map((group) => candidateEvidence(group, columnId).allEvidence)
  );
  const groups = currentGroups.map((group, index) => {
    const nested = removal.nested[matches.indexOf(index)];
    return nested ? restorePredicateDelta(group, columnId, nested.removal) : group;
  });
  // Recreate an erased branch rather than merging it into a live group. A peer may have already recreated it.
  const dropped = removal.dropped.filter(({ value }) => {
    const prior = groupEvidence(value, columnId, true);
    return !currentGroups.some((group) => {
      if (group.logic !== value.logic) return false;
      const target = groupEvidence(group, columnId, true);
      return (
        target.keys.length > 0 &&
        (!groupEvidence(group, columnId, false).keys.length || target.keys.some((key) => prior.keys.includes(key)))
      );
    });
  });
  if (
    conditions === current.conditions &&
    !dropped.length &&
    groups.every((group, index) => group === currentGroups[index])
  )
    return current;
  const restored = dropped.length ? insertRemoved(groups, dropped) : groups;
  return { ...current, logic: removal.logic, conditions, ...(restored.length ? { groups: restored } : {}) };
}

function restorePredicates(current: Filter, columnId: string, removal: PredicateRemoval): Filter {
  // An unchanged tree can be restored exactly even when pruning erased the evidence distinguishing siblings.
  if (deepEqual(current, removal.after)) return removal.before;
  const merged = restorePredicateDelta(current, columnId, removal.delta);
  // A change to another root condition need not invalidate an unchanged set of child groups.
  if (
    current.logic === removal.after.logic &&
    removal.before.groups &&
    deepEqual(current.groups, removal.after.groups) &&
    deepEqual(targetKeys(current, columnId), removal.delta.remainingKeys)
  ) {
    return { ...merged, groups: removal.before.groups };
  }
  return merged;
}

export { observePredicates, prunePredicates, restorePredicates };
export type { PredicateObservation, PredicateRemoval };
