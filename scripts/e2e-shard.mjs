#!/usr/bin/env node
// The sharded E2E runner: splits the suite's spec files across N independent
// dev servers (each with its own in-process relay on unique ports) and runs
// them in parallel. The single vite+relay process is the suite's contention
// point (the measured 2026-11: workers 4 on one server flakes under a loaded
// machine, while 4 servers x 2 workers stands clean and ~55% faster; the
// first flake appears at 5 shards).
//
// The split is an LPT (the longest file first) over the measured's
// per-file durations (.tmp/e2e-file-durations.json — the E2E_DURATIONS_FILE's
// override; the json reporter's full-suite's run, parsed by
// scripts/parse-e2e-durations.mjs; the unmeasured's files stand the
// measured's median): the wall clock stands the slowest shard, and the files'
// spread (100x+ over the median) makes the count-balanced round-robin's
// makespan the bounding shard's. The round-robin stands the fallback over the
// absent's durations. Not Playwright's contiguous --shard either: the heavy's
// files cluster alphabetically, and a contiguous chunk lands them all in
// one shard.
//
// Usage: node scripts/e2e-shard.mjs
//   SHARDS  — the shard count (default 4)
//   WORKERS — the per-shard workers (default 2; total = SHARDS * WORKERS)
//   RETRIES — the per-test retries (default 1, the local e2e's stand)
//   SHARD_BASE_PORT — the first dev-server port (default 40000; the relay
//                     sits 100 above it, both inside 40000..40999)
//   E2E_DURATIONS_FILE — the per-file durations' map (the LPT's input;
//                     .tmp/e2e-file-durations.json's default)
//   DRY_RUN — 1 = print the assignment's estimates and exit (no run)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = path.resolve(here, "..");

const SHARDS = Number(process.env.SHARDS ?? 4);
const WORKERS = Number(process.env.WORKERS ?? 2);
const RETRIES = Number(process.env.RETRIES ?? 1);
const BASE_VITE = Number(process.env.SHARD_BASE_PORT ?? 40000);
const BASE_RELAY = BASE_VITE + 100;

if (BASE_RELAY + SHARDS > 40999) {
  console.error(`e2e-shard: SHARDS=${SHARDS} overflows the 40000..40999 port range`);
  process.exit(1);
}

const e2eDir = path.join(repoRoot, "test", "e2e");
const outDir = path.join(repoRoot, ".tmp", "e2e-shard");
const durationsPath = process.env.E2E_DURATIONS_FILE ?? path.join(repoRoot, ".tmp", "e2e-file-durations.json");

const files = readdirSync(e2eDir)
  .filter((name) => name.endsWith(".spec.ts"))
  .sort();

// The LPT's input: the measured's per-file durations over the current's
// files (the stale's map's entries stand ignored). The unmeasured's files
// (the fresh's specs) stand the measured's median.
let durations = {};
try {
  durations = JSON.parse(readFileSync(durationsPath, "utf8"));
} catch {
  durations = {};
}
const measured = files.map((file) => durations[file]).filter((ms) => typeof ms === "number");
const median = measured.length ? measured.sort((a, b) => a - b)[Math.floor(measured.length / 2)] : 0;
const weight = (file) => (typeof durations[file] === "number" ? durations[file] : median);

const buckets = Array.from({ length: SHARDS }, () => []);
const load = Array.from({ length: SHARDS }, () => 0);
if (measured.length) {
  // LPT (the longest file first): each file goes to the least-loaded shard,
  // so the shards' serial weights — the wall clock's bound — stay balanced
  // over the files' spread.
  const order = [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  for (const file of order) {
    const index = load.indexOf(Math.min(...load));
    buckets[index].push(file);
    load[index] += weight(file);
  }
} else {
  // The fallback (no measured's durations): the round-robin by file's count
  // — the heavy's files (the contiguous alphabetical's block) spread one
  // per shard.
  files.forEach((file, index) => buckets[index % SHARDS].push(file));
}

if (process.env.DRY_RUN === "1") {
  console.log(`e2e-shard: DRY_RUN — the assignment's estimates (${SHARDS} shards):`);
  buckets.forEach((bucket, index) =>
    console.log(
      `  shard ${index + 1}: ${bucket.length} files` +
        (measured.length
          ? `, est ${(load[index] / 1000).toFixed(0)}s`
          : " (no durations' file — the round-robin's fallback)")
    )
  );
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const runDir = mkdtempSync(path.join(outDir, "run-"));
console.log(`e2e-shard: logs and test artifacts in ${path.relative(repoRoot, runDir)}`);

/** The dot reporter's final summary lines (a pass prints one "N passed"
 *  line; a failure prints the flaky/failed/did-not-run counts above it). */
function parseSummary(log) {
  const count = (pattern) => Number(log.match(pattern)?.[1] ?? 0);
  return {
    passed: count(/(\d+) passed/),
    failed: count(/(\d+) failed/),
    flaky: count(/(\d+) flaky/),
    didNotRun: count(/(\d+) did not run/),
  };
}

function runShard(index) {
  const vite = BASE_VITE + index + 1;
  const relay = BASE_RELAY + index + 1;
  const shardFiles = buckets[index].map((file) => path.join(e2eDir, file));
  const shard = `shard-${index + 1}`;
  const logPath = path.join(runDir, `${shard}.log`);

  const args = [
    "--no-install",
    "playwright",
    "test",
    "--project=chromium",
    "--workers",
    String(WORKERS),
    "--reporter=dot",
    "--output",
    path.join(runDir, shard),
    ...shardFiles,
  ];
  const child = spawn("npx", args, {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      DOCBLOCKS_PORT: String(vite),
      DOCBLOCKS_RELAY_PORT: String(relay),
      PLAYWRIGHT_RETRIES: String(RETRIES),
    },
  });

  const started = Date.now();
  console.log(
    `shard ${index + 1}/${SHARDS}: ${shardFiles.length} files` +
      (measured.length ? `, est ${(load[index] / 1000).toFixed(0)}s` : "") +
      ` on :${vite} (relay :${relay})`
  );

  return new Promise((resolve) => {
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      writeFileSync(logPath, output);
      const summary = parseSummary(output);
      const totals = `${summary.passed} passed, ${summary.failed} failed, ${summary.flaky} flaky`;
      console.log(`shard ${index + 1}/${SHARDS}: ${totals} (${seconds}s${code === 0 ? "" : ", exit " + code})`);
      resolve({ index, code, summary });
    });
  });
}

const results = await Promise.all(Array.from({ length: SHARDS }, (_, index) => runShard(index)));

const totals = results.reduce(
  (acc, { summary }) => ({
    passed: acc.passed + summary.passed,
    failed: acc.failed + summary.failed,
    flaky: acc.flaky + summary.flaky,
    didNotRun: acc.didNotRun + summary.didNotRun,
  }),
  { passed: 0, failed: 0, flaky: 0, didNotRun: 0 }
);

console.log(
  `e2e-shard: ${totals.passed} passed, ${totals.failed} failed, ${totals.flaky} flaky` +
    (totals.didNotRun ? `, ${totals.didNotRun} did not run` : "")
);

if (results.some(({ code }) => code !== 0)) process.exit(1);
