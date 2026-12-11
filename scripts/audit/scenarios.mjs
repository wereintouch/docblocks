import { browser, packaging, ui } from "./files.mjs";
import { SECURITY_SAMPLES } from "./security-samples.mjs";

const core = (name, expected, ...cases) => ({ path: `packages/core/test/${name}.test.ts`, expected, cases });
const bridge = (name, expected, ...cases) => ({ path: `apps/playground/test/${name}.test.ts`, expected, cases });

const SCENARIOS = [
  ...SECURITY_SAMPLES,
  {
    id: "D1",
    name: "Additive import preservation and strict validation",
    gap: "No full normalization inventory or audit of every command's numeric validation and atomic rejection.",
    files: [
      core(
        "data-integrity-cross-minor-reader",
        "Unknown v1 marks and opaque v1 block types are present after import/export, not merely accepted by the reader.",
        "an additive v1 mark survives loading (the run keeps the unknown mark)",
        "an additive v1 type loads as opaque data and survives the round trip"
      ),
      core(
        "command-owned-validation",
        "Strict validation reports the nested constructor field path; lenient validation allows the fixture and the imported block round-trips.",
        "rejects prototype-named nested fields in strict mode while preserving them in lenient mode"
      ),
      core("validate", "The validator reports an unsupported schema version.", "rejects an unsupported schema version"),
    ],
  },
  {
    id: "D2",
    name: "Snapshot isolation and atomic text history",
    gap: "No exhaustive aliasing analysis, canvas ordering audit, or coverage of every specialized command and no-op path.",
    files: [
      core(
        "data-integrity-snapshot-aliasing",
        "Mutating a returned multi-select array leaves the next cell read and change count unchanged; mutating a returned point tuple leaves the next geometry read unchanged.",
        "the multi-select cell's snapshot stands no aliasing (the mutation stands no corruption)",
        "the shape's points tuples stand no aliasing (the mutation stands no corruption)"
      ),
      core(
        "transact",
        "A three-command text edit emits one update, undo restores the baseline JSON, and the attach fixture observes one routed wire update.",
        "batches 3 commands into one update and one undo step",
        "emits the batch update with the local origin and once on the wire"
      ),
      core(
        "history-timestamp",
        "Undo of a stale edit does not stamp a new time, emit an update, or leave a ghost redo step.",
        "a stale step the peer already converged past stands no timestamp, no ghost step"
      ),
    ],
  },
  {
    id: "D3",
    name: "Two-replica text and ownership survivors",
    gap: "Fixed two-peer schedules, not a proof over all interleavings, initialization paths, or concurrent table column associations.",
    files: [
      core(
        "concurrency",
        "One JSON import supplies a binary snapshot to the second replica; after opposite-end edits and bidirectional exchange, both replicas read the paragraph with both inserted delimiters.",
        "retains both edits to an imported paragraph when peers share its binary snapshot"
      ),
      core(
        "concurrency-text",
        "Exchanging concurrent bold/italic changes keeps both marks over the crossed range and identical text; local format undo/redo preserves the peer's insertion.",
        "concurrent bold + italic keep the text intact (a->b delivery)",
        "undo/redo of a format over a remote edit keeps the text valid"
      ),
      core(
        "concurrency-owner",
        "Concurrent moves yield one owner, and deleting the losing container leaves the block and its text reachable.",
        "a block has exactly one owner after two concurrent moves",
        "deleting the losing container preserves the block and its text"
      ),
    ],
  },
  {
    id: "D4",
    name: "Relinked table history and reference-bridge batch isolation",
    gap: "No production authorization, durability, or full capability/draft lifecycle review; the in-memory bridge does not stand for a deployed database.",
    files: [
      ui(
        "database-integrity-relink.test.tsx",
        "A late insert receipt does not seed revisions for the new table; completion over the previous table does not add undo history after relink.",
        "a late insert receipt does not seed revisions for a different table",
        "an in-flight op of the previous table stands no undo entry after the relink"
      ),
      bridge(
        "database-bridge-batch",
        "On the reference bridge, a failed batch leaves row IDs and event head unchanged; a stale CAS returns a conflict and a subsequent unversioned write is visible.",
        "a failed op rolls the whole batch back (no partial envelope, the ops[i] path)",
        "the CAS: the stale expectedRevision rejects with the conflict (the fresh one commits)"
      ),
    ],
  },
  {
    id: "R1",
    name: "Existing-room bootstrap, offline edit flush, and relay roundtrip",
    gap: "The real sockets use a local in-memory relay; these samples do not establish production delivery, reconnection policy, or persistence after relay failure.",
    files: [
      core(
        "sync-attach-open",
        "Opening an existing room emits nothing and loads its state; attaching a seeded document calls the fake provider's send once.",
        "sends nothing and converges to the provider's room state",
        "the seeded path still bootstraps its pre-attach layout"
      ),
      core(
        "sync-attach-edge",
        "The fake cross-delivery applies remote data without a second send or feedback loop.",
        "cross-delivery inside the send path is applied remotely without a loop or double-send"
      ),
      core(
        "ws-provider-replay",
        "Replay exposes received text only; reconnect flushes the offline local edit and a peer catch-up contains both strings.",
        "replays received text but keeps an unacknowledged offline edit in outgoing sync"
      ),
      browser(
        "sync",
        "Over the playground WebSocket relay, typing on A delivers hello to B and typing on B delivers helloworld back to A. After B reconnects, it displays both the original and new text from A.",
        "text syncs both directions",
        "reconnect resyncs and stays live"
      ),
    ],
  },
  {
    id: "R2",
    name: "Database view reset, stale delivery, and receipt reconciliation sample",
    gap: "No guarantee of exactly-once operation or server-side revocation for external consumers; receipts and permission reset are synthetic reference fixtures.",
    files: [
      ui(
        "database-pending-reset.test.tsx",
        "Across four deferred outcomes, a permission reset clears prior rows/cursor/history, then uses the replacement rows, revision, cursor, and subscription. An unrelated edit is visible during reset and its undo remains available after completion.",
        ...["resolves", "rejects"].flatMap((outcome) =>
          ["during the reset", "after the replacement snapshot"].map(
            (phase) => `preserves the permission-loss reset when a pending row update ${outcome} ${phase}`
          )
        )
      ),
      ui(
        "database-stream-recovery.test.tsx",
        "Transient read failure preserves rows and shows error state; a duplicate does not refetch; retry rereads without mutating.",
        "a transient refusal stands the error (the page holds, the stale redelivery stands the drop, the retry re-reads without mutation)"
      ),
      bridge(
        "database-bridge-idempotency",
        "Same operation ID and body return the stored receipt with one row effect; receipt lookup reports the committed outcome.",
        "the same operationId + the same body returns the stored receipt (no second effect)"
      ),
    ],
  },
  {
    id: "R3",
    name: "Missing file and failed PDF preview fallbacks",
    gap: "The browser exercise injects a worker failure; it does not verify production worker deployment or a browser's native viewer.",
    files: [
      ui(
        "file-block.test.tsx",
        "A rejected file lookup replaces the spinner with a static missing-file card.",
        "stands the missing placeholder (the static card, no spinner) over a rejected get"
      ),
      ui(
        "pdf-page-failure.test.tsx",
        "Mocked PDF page or load failure displays a native viewer iframe and the current download link; the page-failure case also checks for unhandled rejections.",
        "offers the current file's download link beside the native viewer on a page failure",
        "offers the current file's download link beside the native viewer on a load failure"
      ),
      browser(
        "pdf",
        "Blocking the PDF worker puts the preview into its error state. The current file downloads with its original filename and exact bytes while the editor URL stays unchanged over the settle window.",
        "downloads the original PDF in edit mode when the preview worker is unavailable"
      ),
    ],
  },
  {
    id: "C1",
    name: "Clean archive consumer and import boundary fixtures",
    gap: "One Node/toolchain combination; no complete bundler matrix, bundle size measurement, or registry/release verification.",
    files: [
      packaging(
        "An offline clean consumer exercises the installed core, UI and subpaths, resolves CSS, and compiles against installed declarations in strict bundler and NodeNext modes.",
        "the clean consumer imports the core entry + the react-ui entry / subpaths and resolves the CSS over the installed copy",
        "strict bundler and nodenext consumers check declarations from their own install"
      ),
      {
        path: "test/packaging/eslint-boundaries.test.mjs",
        expected:
          "Fixture imports prove representative core-internal and heavyweight peer boundaries reject invalid imports and still allow the public API.",
        cases: ["ESLint import boundary regression tests passed"],
      },
    ],
  },
  {
    id: "C2",
    name: "Store subscription gap and browser keyboard undo",
    gap: "No general latency, memory, or asymptotic cost measurement, nor comprehensive browser/assistive technology coverage.",
    files: [
      ui(
        "store-resync.test.ts",
        "Resync picks up a change in the pre-subscription window and preserves block and metadata identities when the snapshot has not changed.",
        "applies the changes committed before the subscription (the mount window)",
        "keeps every reference when the doc did not move",
        "keeps the unchanged blocks' references over an unmoved snapshot"
      ),
      browser(
        "block-editing-blocks",
        "The keyboard deletes selected rows and Ctrl+Z restores them in both panes, demonstrating the editor still receives the undo hotkey.",
        "the gutter multi-select delete is undone by the hotkey (the focus stays inside the editor)"
      ),
    ],
  },
  {
    id: "C3",
    name: "Settled negative presence assertion with positive controls",
    gap: "Does not compare the full CI/workspace inputs or all negative assertions. This is sampled execution, not a gate effectiveness claim.",
    files: [
      browser(
        "presence-sharing",
        "The peer roster is visible before a settle window with no rendered caret for default-off; shared and targeted grants have positive caret checks, and a non-recipient observes ciphertext without a caret.",
        "the default grant is off: the selection stands unpublished, the roster stands",
        'the "everyone" grant: the plaintext caret lands over the room',
        "the targeted grant: the addressed peer sees the caret",
        "the targeted grant over a stranger: the peer stands no caret, the roster stands"
      ),
    ],
  },
];

export { SCENARIOS };
