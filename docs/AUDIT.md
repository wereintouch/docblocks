# Auditing docblocks

Use this document as the assignment for an independent audit of a public checkout:

> Audit docblocks at the supplied revision (default: current HEAD). Follow `docs/AUDIT.md` in order. Examine the contracts, implementation and tests. Do not fix findings. Return one Markdown report in the requester's language, including the coverage ledger even if there are no findings.

The priorities are **security**, **data integrity**, then **recovery after failure**. A reader seeing unpublished text, two replicas silently losing the same edit, and a client reporting success for a write of unknown outcome are three different failures. Test for each; a green suite or two identical replicas does not rule them out.

## Establish the baseline

1. Record the commit SHA, package versions, working-tree status and scope. Use the supplied revision without switching branches or discarding changes. Identify any local differences included in the review. Record any time limit, omitted workspace or restricted check up front.
2. Use the [core README](../packages/core/README.md), [UI consumer contract](../packages/react-ui/README.md), [data format](data-format.md), [API](api.md), [selection model](selection.md), [database bridge](database-bridge.md) and [architecture](architecture.md) **at that revision** to establish expected behavior. Use exports, implementation, build configuration and assertions to establish actual behavior. If two public promises conflict, cite both; do not silently pick the one that matches the code.
3. Draw the ownership boundary. Core owns the document and wire-update semantics. The UI owns rendering, editing and integration with consumer callbacks. The consumer owns persistence, authorization, blob resolution and the external database. Review the playground as a reference consumer, not as the shipped server. A consumer obligation is not a missing package feature; check whether the package actually gives the consumer the means to meet it.
4. Default to static, read-only inspection. Do not install dependencies, change the checkout, contact external services, publish packages or file public issues. Only run builds, tests or packaging checks in a disposable local copy when execution and its side effects are authorized. Use synthetic data, no credentials and no external targets. Redact sensitive evidence; send the report to the requester, not to a public tracker.

## Coverage ledger

Work through the check IDs in order. For each, cite the public promise, inspect the reachable implementation, and locate the closest assertion. Record what the assertion actually observes. A search match, a test name, a count of tests or the absence of a particular coding pattern is not proof. If time runs out, leave explicit gaps rather than substituting a broad documentation or style sweep.

### 1. Security: who can observe or change what?

- **S1 — Access and presence.** Start with distinct published and live content. Trace the editor, live read-only view and published viewer separately, including the case with no published snapshot. Check what data and transport each receives, not just which buttons are hidden. Trace a write-capable interaction in read-only mode and selection sharing without a grant. Inspect document updates, awareness traffic and callbacks separately: no visible change does not prove no disclosure or write.
- **S2 — Untrusted content.** Follow clipboard input, imported or synced blocks, links, embeds, diagram text and resolved blob URLs to their final render, navigation or export destination. For each destination identify the applicable validation, escaping or isolation and its default. A valid link for navigation still needs attribute escaping in generated HTML. Check the embed sandbox for trusted and untrusted content, including the no-override path; a configurable restriction is not evidence that the default applies it.
- **S3 — Distributed artifacts.** Inspect package file lists, existing packaging assertions and release entry points for unintended files, credentials or undocumented privileges. Distinguish files present in a checkout from those included in a package. Record paths and impact, never secret values. Inspect publish steps as text; do not execute them.

### 2. Data integrity: what must survive an edit, sync or reload?

- **D1 — Import, edit, export.** Follow strict command validation and tolerant reads separately. Use the compatibility fixtures for known blocks, unknown additions and unsupported majors. Compare input and exported data under the documented normalization rules: being readable, renderable and preserved on save are distinct promises. Check dynamic keys, invalid numeric values and typed rejection without partial mutation.
- **D2 — Snapshot and transaction boundaries.** Start with a non-default nested value, mutate the returned snapshot, then read the document again and check for updates. Trace one logical command, a no-op and undo: inspect document contents, undo depth or behavior, and wire notifications. Check semantic commands against specialized storage, notably widths keyed by column identity, derived canvas order and character marks on shared text.
- **D3 — Concurrent edits.** With identifiable edits from two peers, inspect initialization, move/remove, text formatting and local undo across a remote edit. After all missing updates are delivered, check both convergence **and** expected survivors: content, character identity, reachable children, unique parentage and column associations. Compare serialized bytes only where byte stability is promised. Record edit and delivery order; for randomized schedules record the seed.
- **D4 — External table writes.** Trace bridge and table identity from edit or draft start through asynchronous completion, rollback and undo, including a table switch while a write is pending. Check the revision used for a conflicting edit, negotiated capabilities, batch atomicity and idempotent retry. Verify both the intended table and an unrelated table against their baselines. Do not infer server-side enforcement from a disabled UI control.

### 3. Recovery: what happens after an interruption?

- **R1 — Document sync.** Distinguish opening an existing document from attaching a nonempty one. Follow queued sends, disconnect, reconnect, duplicate delivery and teardown. Check that peers catch up after missing state is supplied, remote updates are not echoed, and a remote change is not undone as a local one. Do not require convergence while information is permanently missing.
- **R2 — External table recovery.** Trace snapshot → subscription → replay, an old duplicate, a gap, a lost write response and permission loss. Identify who refetches state, who can query an operation receipt, and who is allowed to retry. Check the final rows, cursor, revision, subscription and visible pending/error state. An unknown outcome is not proof that the write failed; restoration of the view is not proof of exactly-once execution.
- **R3 — Degraded rendering.** Follow a missing blob, unavailable PDF worker or unavailable integration to the visible fallback. Check whether unaffected content remains usable, stale content is cleared and retry targets the current resource. Distinguish an optional diagnostic from the failure it is meant to explain: the presence or absence of a warning does not establish whether the user can still open the file.

### 4. Consumer contracts and verification quality

- **C1 — Package boundaries and release.** Trace `sync` → `core` → `schema` and UI imports through core's public API. Distinguish a plain-data read helper from mutation through raw Yjs. For each package, follow exports, declarations, peers, base and subpath imports, assets and build/pack lifecycle to a clean consumer. Installation requirements are distinct from what the base entry loads. A `sideEffects` declaration alone does not measure bundle size. Check what the playground actually resolves before treating its tests as package evidence.
- **C2 — Editor behavior and cost.** Trace one text or table edit from browser input through a command to store projection, selection and render. Check the subscription gap on mount, reference stability for untouched blocks, cleanup after unmount, keyboard operation and focus after undo. Report a performance defect against an observable cost or promised bound, not a component's size.
- **C3 — Strength of the gates.** Compare public claims with actual workspace, lint, type, packaging and CI inputs. Read critical assertions: a negative assertion must span the interval in which the unwanted effect could occur. Prefer observable readiness and controlled clocks for expiry; elapsed time can itself be the subject of an input or animation test. Distinguish tests collected from tests executed, retries from first-pass success, and source tests from tests of built packages.

## Isolated local verification

With local execution authorized, run `make audit-local` (or `make audit-local AUDIT_REV=<commit>`). It exports **committed files only**; an uncommitted fix is not part of the result. The selected revision must include the runner. Use trusted revisions only: this isolates networking and test state, not the host filesystem from hostile code.

Prerequisites: Linux with unprivileged user, PID and network namespaces enabled, `unshare`, `ip`, GNU `cp`, Git, tar, a supported Node/npm installation, the matching installed Playwright Chromium, and a warm npm content cache for both the lockfile and the clean tarball consumer. Set `AUDIT_NPM_CACHE` to a dedicated cache directory (containing `_cacache`) and `PLAYWRIGHT_BROWSERS_PATH` to the browser cache if they are not in the default locations. Provision those prerequisites separately; the audit does not download missing dependencies. Reserve disk space for a disposable copy of the cache, dependencies and build. npm configuration and credentials are not forwarded.

Each invocation creates a separate home, temp directory, build and loopback network. Playground HTTP uses **40190**, its WebSocket relay **40191**, both within **40099–40199**. No port is published on the host. Parallel runs can reuse those numbers; no other project's server is reused or stopped. There is no host-network fallback. The disposable workspace is removed after the run; the printed results directory contains `setup.log`, `report.md`, `report.json`, and execution evidence when available.

The registry in `scripts/audit/scenarios.mjs` lists mandatory samples for all 13 IDs. Each sample specifies the assertion that must run, its expected observation and the remaining gap. A passing command with a missing, skipped or retried case cannot clear a sample. An unavailable prerequisite yields an incomplete audit, not a confirmed product defect. Exit 0 means every registered sample passed on that revision; it does not certify external authorization, published artifacts or untested configurations. Keep static review for source contracts and for paths outside the registry.

## Evidence and classification

For each candidate, write down **contract → owning component → reachable input → observed outcome → consequence**. Read the nearest guard, caller and regression test looking for evidence that refutes it. If a probe and the source disagree, check the setup, actual package resolution and build freshness before drawing a conclusion. For safe local behavior checks, record the starting state, input, expected and actual results, runtime and command. A static trace can confirm a defect when it establishes the entire path; label it as static rather than claiming execution.

When local execution is authorized, use the [root verification commands](../README.md#commands-run-from-the-repo-root). Build before checking dependent workspaces. Start with `make build`, `make check` and `make unit`; select `make e2e-file F=<spec>` for browser-only guarantees and `npm run test:packaging` for artifact claims if their prerequisites are authorized and available. Record exact commands, exit codes, runtime/browser versions and skipped prerequisites. A stale build, unavailable browser or skipped install is a limitation, not a product failure.

Apply the same decision rule on every run:

1. **Confirmed finding:** the evidence establishes a violated promise or concrete harm under a supported configuration. Documentation of a default explains its intent; it does not waive a demonstrated trust-boundary failure. Conversely, an explicitly trusted input is not evidence about the untrusted path. State the actual preconditions.
2. **Coverage gap:** a material guarantee has no adequate assertion or could not be verified. Name the missing observation and the smallest safe check that would resolve it. Do not count it as a product defect. An unresolved suspicion belongs here, not in the severity totals.
3. **Expected or out of scope:** behavior matches the applicable contract, or the obligation belongs to another component. Cite the boundary if it matters to the verdict. For example, the absence of a UI call to `getOperationStatus` is not itself a defect: the [bridge contract](database-bridge.md) assigns receipt reconciliation to the consumer. Reopen the question if ownership or reachable behavior changes.

Assign the **first applicable severity** to confirmed findings only:

- **Critical:** Unauthorized disclosure or mutation across a trust boundary, or unrecoverable loss or corruption of user data through a supported path.
- **High:** Wrong-target or lost edits that can be recovered; persistent divergence after catch-up; a core workflow or shipped package unusable without a viable workaround.
- **Medium:** A supported operation yields a wrong result or becomes unavailable, with bounded impact and a viable workaround.
- **Low:** A verified, localized contract or documentation discrepancy with no demonstrated loss, exposure or blocked workflow.

Use reachability and recovery evidence to justify the level. Do not inflate severity because a check is high priority. Merge symptoms that share a cause and fix. Sort findings by severity, then check ID and repository-relative location; use `check ID / affected symbol / broken guarantee` as the comparison key across revisions rather than a run-specific number.

## Report to return

1. **Scope and verdict.** SHA, local differences, static or executed review, limits, confirmed counts by severity and the highest-impact consequence. Say “no confirmed findings in the reviewed scope” rather than certifying an untested system.
2. **Confirmed findings.** For each: comparison key, severity, package, public contract and `path:line` evidence, supported preconditions, expected vs. actual result, consequence, recommended correction and a regression assertion. Distinguish a failing baseline from a check that could not start.
3. **Coverage ledger.** One row per check ID above: `ID | reviewed paths and assertions | static / executed | result | finding key or gap`. Use `violation`, `no violation observed`, `partial`, `not checked` or `not applicable` (give the reason). Cite the actual scenarios sampled; reviewing one path does not clear a whole subsystem.
4. **Verification log.** Commands and exit codes, or `not run` and why. Include enough non-sensitive inputs and scheduling details to repeat observations at the same revision.
5. **Residual risk and next actions.** List unverified high-priority guarantees first. Separate fixes for confirmed defects from checks needed to resolve gaps. For a repeat audit, match comparison keys and label previous findings resolved only when the affected path has been rechecked.
