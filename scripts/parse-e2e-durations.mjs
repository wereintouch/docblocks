#!/usr/bin/env node
// The e2e file durations' analysis: parse a Playwright JSON report (the
// --reporter=json full-suite's run) into the per-file durations' map —
// scripts/e2e-shard.mjs's LPT's input — and compare the shard layouts
// (the round-robin's makespan over the LPT's) on the same weights.
//
// The failed/timedOut's tests carry the budget's capped duration in the
// report (the 30 s's stand, not the test's): the --last-failed's isolated's
// re-run stands the measured's stand for them.
//
// Usage: node scripts/parse-e2e-durations.mjs <report.json> [SHARDS] [out.json]
//   <report.json> — the json reporter's output
//   SHARDS        — the layout simulation's shard count (default 4)
//   out.json      — the durations' map's output (the default:
//                   .tmp/e2e-file-durations.json over the repo root)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = path.resolve(here, "..");

const reportPath = process.argv[2];
if (!reportPath) {
  console.error("usage: node scripts/parse-e2e-durations.mjs <report.json> [SHARDS] [out.json]");
  process.exit(1);
}
const SHARDS = Number(process.argv[3] ?? 4);
const outPath = process.argv[4] ?? path.join(repoRoot, ".tmp", "e2e-file-durations.json");

const report = JSON.parse(readFileSync(reportPath, "utf8"));

// File suite -> [specs | the nested describe's suites] -> tests -> results;
// the LAST result per test is the nominal duration (the retry's extra wall
// time stands out of the next run's weight).
const byFile = {};
const failedTests = [];
let specs = 0;
let tests = 0;
let retried = 0;
let failed = 0;
let flaky = 0;
const walk = (suite, file) => {
  for (const spec of suite.specs ?? []) {
    specs++;
    for (const test of spec.tests ?? []) {
      tests++;
      const results = (test.results ?? []).filter((r) => !String(r.status).startsWith("skipped"));
      if (results.length > 1) retried++;
      const last = results.at(-1);
      if (!last) continue;
      if (last.status === "failed" || last.status === "timedOut") {
        failed++;
        failedTests.push(`${file}: ${spec.title}`);
      } else if (results.length > 1) flaky++;
      byFile[file] = (byFile[file] ?? 0) + last.duration;
    }
  }
  for (const sub of suite.suites ?? []) walk(sub, file);
};
for (const suite of report.suites) walk(suite, suite.file);

const rows = Object.entries(byFile)
  .map(([file, ms]) => [file, ms / 1000])
  .sort((a, b) => b[1] - a[1]);
const total = rows.reduce((acc, [, t]) => acc + t, 0);
const vals = rows.map(([, t]) => t).sort((a, b) => a - b);
const pct = (p) => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))];

console.log(`report: ${reportPath}`);
console.log(
  `files: ${rows.length}, specs: ${specs}, tests: ${tests}, retried: ${retried}, failed: ${failed}, flaky: ${flaky}`
);
console.log(`serial sum: ${total.toFixed(0)}s (${(total / 60).toFixed(1)} min)`);
console.log(
  `median: ${pct(0.5).toFixed(1)}s, p90: ${pct(0.9).toFixed(1)}s, max/min: ${(vals.at(-1) / vals[0]).toFixed(0)}x`
);

console.log("\nTOP 20 files:");
for (const [file, t] of rows.slice(0, 20)) console.log(`${t.toFixed(1).padStart(7)}s  ${file}`);

// The layout's simulation over the measured weights.
const files = rows.map((row) => row[0]);
const weight = (f) => byFile[f] / 1000;

const roundRobin = Array.from({ length: SHARDS }, () => 0);
files
  .slice()
  .sort()
  .forEach((f, i) => (roundRobin[i % SHARDS] += weight(f)));

const lpt = Array.from({ length: SHARDS }, () => 0);
for (const [, t] of rows) lpt[lpt.indexOf(Math.min(...lpt))] += t;

const fmt = (arr) => arr.map((s) => s.toFixed(0)).join(" / ");
console.log(`\nlayout simulation (${SHARDS} shards, serial weights):`);
console.log(`  round-robin: ${fmt(roundRobin)}  (max ${Math.max(...roundRobin).toFixed(0)}s)`);
console.log(`  LPT greedy:  ${fmt(lpt)}  (max ${Math.max(...lpt).toFixed(0)}s)`);
console.log(
  `  makespan delta: ${(100 * (1 - Math.max(...lpt) / Math.max(...roundRobin))).toFixed(0)}% shorter critical shard`
);

// The per-file map for the sharded runner.
writeFileSync(outPath, JSON.stringify(Object.fromEntries(rows.map(([f, t]) => [f, Math.round(t * 1000)])), null, 2));
console.log(`\nwrote ${outPath}`);
if (failedTests.length) {
  console.log(
    `\nFAILED/TIMEOUT (${failedTests.length}) — the budget's capped's duration's stand over them; the --last-failed's re-run stands the measured's:`
  );
  for (const f of failedTests) console.log(`  ${f}`);
}
