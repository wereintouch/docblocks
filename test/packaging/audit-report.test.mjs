import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { buildReport, parseNode, parsePlaywright, parseVitest, renderMarkdown } from "../../scripts/audit/report.mjs";
import { SCENARIOS } from "../../scripts/audit/scenarios.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const SHA = "a".repeat(40);
const FILE = "packages/core/test/example.test.ts";
const CASE = "keeps both edits";
const SAMPLE = [
  {
    id: "D3",
    name: "Two edits",
    gap: "Other schedules",
    files: [{ path: FILE, expected: "Both edits survive", cases: [CASE] }],
  },
];
const COMMAND = { argv: ["node", "vitest"], cwd: "packages/core", exitCode: 0, log: "evidence/unit.log" };

function vitest(status = "passed", retryCount = 0, path = FILE, title = CASE) {
  const name = resolve(ROOT, path);
  return parseVitest(
    ROOT,
    {
      testResults: [{ name, status: "passed", assertionResults: [{ title, fullName: title, status }] }],
    },
    {
      files: [{ name, cases: [{ title, retryCount, repeatCount: 0, failedAsExpected: false }] }],
      errors: 0,
    }
  );
}

function classify(evidence, command = COMMAND) {
  return buildReport({ sha: SHA }, SAMPLE, [{ paths: [FILE], command, ...evidence }]);
}

test("requires exact files and named cases, not a successful command or a matching basename", () => {
  assert.equal(classify(vitest()).scenarios[0].status, "passed");
  assert.equal(classify(vitest("passed", 0, "test/example.test.ts")).scenarios[0].status, "not checked");
  const report = classify(vitest("passed", 0, FILE, "only one edit"));
  assert.equal(report.passed, false);
  assert.match(report.scenarios[0].files[0].reason, /Missing required case/);
  assert.match(renderMarkdown(report), /Other schedules/);
  assert.match(renderMarkdown(report), /evidence\/unit\.log/);
});

test("rejects skipped, retried, failed, empty, and infrastructure-only runs", () => {
  assert.equal(classify(vitest("skipped")).scenarios[0].status, "not checked");
  assert.equal(classify(vitest("passed", 1)).scenarios[0].status, "not checked");
  assert.equal(classify(vitest("failed")).scenarios[0].status, "failed");
  assert.equal(classify(vitest("failed", 0, FILE, "unrelated case")).scenarios[0].status, "not checked");
  assert.equal(classify({ files: new Map([[FILE, { cases: [] }]]) }).passed, false);
  assert.equal(classify({ files: new Map() }).scenarios[0].status, "not checked");
  const command = { ...COMMAND, exitCode: 1 };
  assert.equal(classify(vitest(), command).scenarios[0].status, "not checked");
});

test("Playwright validates exact nested spec locations and first-attempt Chromium results", () => {
  const path = "test/e2e/probe.spec.ts";
  const sample = [{ ...SAMPLE[0], files: [{ ...SAMPLE[0].files[0], path }] }];
  const attempt = { status: "passed", retry: 0 };
  function verdict(overrides = {}, file = "probe.spec.ts", errors = []) {
    const result = parsePlaywright(ROOT, {
      config: { rootDir: join(ROOT, "test/e2e") },
      errors,
      suites: [
        {
          file,
          suites: [
            {
              file,
              specs: [
                {
                  file,
                  title: CASE,
                  tests: [
                    {
                      status: "expected",
                      expectedStatus: "passed",
                      projectName: "chromium",
                      results: [attempt],
                      ...overrides,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    return buildReport({ sha: SHA }, sample, [{ paths: [path], command: COMMAND, ...result }]).scenarios[0].status;
  }
  assert.equal(verdict(), "passed");
  assert.equal(verdict({}, "elsewhere/probe.spec.ts"), "not checked");
  assert.equal(verdict({ status: "flaky", results: [{ ...attempt, retry: 1 }] }), "not checked");
  assert.equal(verdict({ expectedStatus: "failed" }), "not checked");
  assert.equal(verdict({ results: [] }), "not checked");
  assert.equal(verdict({}, "probe.spec.ts", [{ message: "server unavailable" }]), "not checked");
});

test("packaging needs runtime and clean type evidence, not just a success banner", () => {
  const scenario = SCENARIOS.find(({ id }) => id === "C1");
  const [packaging] = scenario.files;
  const [runtime, types] = packaging.cases;
  function verdict(log, exitCode) {
    const batch = {
      paths: [packaging.path],
      command: { ...COMMAND, exitCode },
      markers: true,
      ...parseNode(packaging.path, log),
    };
    return buildReport({ sha: SHA }, [{ ...scenario, files: [packaging] }], [batch]).scenarios[0].status;
  }
  assert.equal(verdict(`  ✓ ${runtime}\n  ✓ ${types}\n`, 0), "passed");
  assert.equal(verdict(`  ✓ ${runtime}\npackaging: all checks passed\n`, 0), "not checked");
  assert.equal(verdict("  ✗ npm install failed: ENOTCACHED\n", 1), "not checked");
  assert.equal(verdict(`  ✓ ${runtime}\n  ✗ ${types}\n`, 1), "failed");
});

test("packaging markers match clean consumer output", () => {
  const scenario = SCENARIOS.find(({ id }) => id === "C1");
  const [packaging] = scenario.files;
  const output = `installing both tarballs into a clean project …
  ✓ the clean consumer loads the entries, conformance JSON, and CSS from the installed packages
  ✓ strict bundler and nodenext consumers check declarations from their own install

packaging: all checks passed
`;
  const batch = {
    paths: [packaging.path],
    command: COMMAND,
    markers: true,
    ...parseNode(packaging.path, output),
  };
  assert.equal(buildReport({ sha: SHA }, [{ ...scenario, files: [packaging] }], [batch]).scenarios[0].status, "passed");
});

test("the runner cannot start services without the isolated launcher", () => {
  const dir = mkdtempSync(join(tmpdir(), "docblocks-audit-host-"));
  try {
    const result = spawnSync(process.execPath, ["scripts/audit/run.mjs"], {
      cwd: ROOT,
      env: { AUDIT_RESULT_DIR: dir, AUDIT_SHA: SHA },
    });
    assert.equal(result.status, 1);
    const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
    assert.match(report.blockedReason, /loopback-only network namespace/);
    assert.deepEqual(report.commands, []);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("blocked CLI works without workspace setup, runs nothing, and lists all mandatory scenarios", () => {
  const cwd = mkdtempSync(join(tmpdir(), "docblocks-audit-report-"));
  try {
    const dir = join(cwd, "result");
    const reason = "Prerequisite unavailable | `local`\nSecond line";
    const env = { AUDIT_RESULT_DIR: dir, AUDIT_SHA: SHA };
    const result = spawnSync(process.execPath, [join(ROOT, "scripts/audit/run.mjs"), "--blocked", reason], {
      cwd,
      env,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(readdirSync(dir).sort(), ["report.json", "report.md"]);
    const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
    assert.equal(report.sha, SHA);
    assert.equal(report.blockedReason, reason);
    assert.deepEqual(report.commands, []);
    assert.deepEqual(
      report.scenarios.map(({ id }) => id),
      ["S1", "S2", "S3", "D1", "D2", "D3", "D4", "R1", "R2", "R3", "C1", "C2", "C3"]
    );
    assert.deepEqual(
      report.scenarios.map(({ id }) => id),
      SCENARIOS.map(({ id }) => id)
    );
    assert.ok(report.scenarios.every(({ status }) => status === "not checked"));
    assert.match(readFileSync(join(dir, "report.md"), "utf8"), /Prerequisite unavailable/);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
