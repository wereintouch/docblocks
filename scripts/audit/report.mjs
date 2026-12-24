import { writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

function exactPath(root, name, base = root) {
  if (typeof name !== "string" || !name) throw new Error("Reporter omitted a file path");
  return relative(root, resolve(base, name)).split(sep).join("/");
}

function insertFile(files, path, value) {
  if (files.has(path)) throw new Error(`Duplicate file in evidence: ${path}`);
  files.set(path, value);
}

function parseVitest(root, json, attempts) {
  const files = new Map();
  const diagnostics = new Map();
  for (const file of attempts.files) insertFile(diagnostics, exactPath(root, file.name), file.cases);
  for (const file of json.testResults) {
    const path = exactPath(root, file.name);
    const sidecar = diagnostics.get(path);
    if (!sidecar || sidecar.length !== file.assertionResults.length) {
      throw new Error(`Vitest case inventory does not match attempt evidence: ${path}`);
    }
    diagnostics.delete(path);
    const cases = file.assertionResults.map(({ title, fullName, status }, index) => {
      const attempt = sidecar[index];
      if (attempt.title !== title || !title) throw new Error(`Vitest case name mismatch: ${path}`);
      if (attempt.failedAsExpected) status = "expected failure";
      else if (attempt.retryCount > 0 || attempt.repeatCount > 0) status = "retried or repeated";
      else if (status === "passed" && (attempt.retryCount !== 0 || attempt.repeatCount !== 0)) status = "unproven";
      return { title, fullName, status };
    });
    insertFile(files, path, {
      cases,
      incomplete: file.status !== "passed" ? file.message || "Vitest file did not pass" : null,
    });
  }
  if (diagnostics.size) throw new Error("Vitest attempt evidence contains additional files");
  const reason = attempts.errors !== 0 ? "Vitest reported unhandled errors or incomplete diagnostics" : null;
  return { files, reason };
}

function playwrightStatus(test) {
  if (test.projectName !== "chromium") return "wrong browser project";
  if (test.expectedStatus === "skipped" || test.status === "skipped") return "skipped";
  if (test.expectedStatus !== "passed") return "expected failure";
  const [attempt] = test.results;
  if (test.status === "flaky" || test.results.length > 1 || (attempt && attempt.retry !== 0)) return "retried";
  if (!attempt) return "not run";
  if (test.status === "unexpected" && ["failed", "timedOut"].includes(attempt.status)) return "failed";
  if (test.status === "expected" && attempt.status === "passed") return "passed";
  return `${test.status}/${attempt.status}`;
}

function parsePlaywright(root, json) {
  const files = new Map();
  const base = json.config.rootDir;
  const walk = (suite, path, ancestors, cases) => {
    if (exactPath(root, suite.file, base) !== path) throw new Error("Playwright suite file mismatch");
    for (const spec of suite.specs ?? []) {
      if (exactPath(root, spec.file, base) !== path || !spec.title)
        throw new Error("Playwright spec file or title mismatch");
      const fullName = [...ancestors, spec.title].join(" › ");
      const status = spec.tests.length === 1 ? playwrightStatus(spec.tests[0]) : "missing or duplicate executions";
      cases.push({ title: spec.title, fullName, status });
    }
    for (const child of suite.suites ?? []) walk(child, path, [...ancestors, child.title], cases);
  };
  for (const suite of json.suites) {
    const path = exactPath(root, suite.file, base);
    const cases = [];
    walk(suite, path, [], cases);
    insertFile(files, path, { cases });
  }
  return { files, reason: json.errors.length ? "Playwright reported a top-level runner or setup error" : null };
}

function parseNode(path, text) {
  const cases = [];
  for (const line of text.split(/\r?\n/).map((value) => value.trim())) {
    const marker = /^([✓✗]) (.+)$/.exec(line);
    if (marker) cases.push({ title: marker[2], status: marker[1] === "✓" ? "passed" : "failed" });
    else if (line === "ESLint import boundary regression tests passed") cases.push({ title: line, status: "passed" });
  }
  return { files: new Map([[path, { cases }]]) };
}

function assessFile(test, batch, blockedReason) {
  const actual = batch?.files?.get(test.path);
  const cases = actual?.cases ?? [];
  const result = { ...test, command: batch?.command ?? null, observedCases: cases };
  const gap = (reason) => ({ ...result, status: "not checked", reason });
  if (blockedReason) return gap(blockedReason);
  if (!batch) return gap("Mandatory file was not scheduled");
  if (batch.reason || batch.command.error || batch.command.signal) {
    return gap(batch.reason || batch.command.error || `Command terminated by ${batch.command.signal}`);
  }
  if ([...batch.files.keys()].some((path) => !batch.paths.includes(path)))
    return gap("Reporter contains an unexpected test path");
  if (!cases.length) return gap(actual?.incomplete || "Mandatory file reported no cases");
  const missing = test.cases.filter((title) => cases.filter((entry) => entry.title === title).length !== 1);
  const failed = cases.find(({ title, status }) => status === "failed" && test.cases.includes(title));
  if (failed) return { ...result, status: "failed", reason: `Case did not pass: ${failed.title}` };
  if (batch.markers && cases.some(({ status }) => status === "failed")) {
    return gap("Standalone verification stopped without conclusive named assertion evidence; see the command log");
  }
  if (missing.length) return gap(`Missing required case or duplicate result: ${missing.join("; ")}`);
  const incomplete = cases.find(({ status }) => status !== "passed");
  if (incomplete || actual.incomplete) {
    return gap(actual.incomplete || `Case has no first-pass success: ${incomplete.title} (${incomplete.status})`);
  }
  if (batch.command.exitCode !== 0) return gap("Command exited unsuccessfully; see its evidence log");
  return { ...result, status: "passed", reason: null };
}

function buildReport(metadata, registry, batches) {
  const scenarios = registry.map(({ files, ...definition }) => {
    const results = files.map((test) =>
      assessFile(
        test,
        batches.find(({ paths }) => paths.includes(test.path)),
        metadata.blockedReason
      )
    );
    const status = results.some((result) => result.status === "failed")
      ? "failed"
      : results.length && results.every((result) => result.status === "passed")
        ? "passed"
        : "not checked";
    return { ...definition, mandatory: true, status, files: results };
  });
  return {
    schemaVersion: 1,
    ...metadata,
    passed: scenarios.length > 0 && scenarios.every(({ status }) => status === "passed"),
    interpretation:
      "Statuses describe sampled verification, not findings. Non-passes need evidence triage; setup failures are not product defects.",
    commands: batches.map(({ command }) => command),
    scenarios,
  };
}

function markdownText(value) {
  return String(value ?? "not recorded")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\\`*_{}[\]()#+!|]/g, "\\$&")
    .replace(/\r?\n/g, "<br>");
}

function renderMarkdown(report) {
  const text = markdownText;
  const lines = [
    "# Isolated docblocks verification",
    "",
    `- Commit: ${text(report.sha)}`,
    `- Method: ${text(report.method)}`,
    `- Node: ${text(report.node)}; Playwright: ${text(report.playwright)}; Chromium: ${text(report.browser)}`,
    `- Packages: ${text(JSON.stringify(report.packages ?? {}))}`,
    `- Verdict: **${report.passed ? "all mandatory samples passed" : "mandatory verification incomplete or failed"}**`,
    `- ${report.interpretation}`,
    ...(report.blockedReason ? [`- Preflight blocked: ${text(report.blockedReason)}`] : []),
    "",
    "## Coverage ledger",
    "",
    "| ID | Mandatory sample | Result | Residual risk |",
    "| --- | --- | --- | --- |",
    ...report.scenarios.map(({ id, name, status, gap }) => `| ${id} | ${text(name)} | ${status} | ${text(gap)} |`),
    "",
    "## Scenario observations",
  ];
  for (const { id, name, files } of report.scenarios) {
    lines.push("", `### ${id} — ${text(name)}`, "");
    for (const file of files) {
      const caseStatuses = file.cases.map((title) => {
        const matched = file.observedCases.filter((entry) => entry.title === title);
        return `  - ${text(title)} — ${matched.length === 1 ? text(matched[0].status) : "missing or duplicate evidence"}`;
      });
      const command = file.command ? `${text(file.command.id)}; log: ${text(file.command.log)}` : "not run";
      lines.push(
        `- **${file.status}** — ${text(file.path)}; command: ${command}`,
        `  - Expected: ${text(file.expected)}`,
        ...(file.reason ? [`  - Reason: ${text(file.reason)}`] : []),
        ...caseStatuses
      );
    }
  }
  lines.push("", "## Verification log", "");
  if (!report.commands.length) lines.push("No verification commands ran.");
  for (const command of report.commands) {
    const settings = command.env ? `; environment overrides: ${text(JSON.stringify(command.env))}` : "";
    lines.push(
      `- ${text(command.id)}: ${text(JSON.stringify(command.argv))} (cwd: ${text(command.cwd)}); exit ${text(command.exitCode)}${command.signal ? `; signal ${text(command.signal)}` : ""}${command.error ? `; ${text(command.error)}` : ""}; log: ${text(command.log)}${command.evidence ? `; JSON: ${text(command.evidence)}` : ""}${command.attempts ? `; attempts: ${text(command.attempts)}` : ""}${settings}`
    );
  }
  lines.push(
    "",
    "External systems, real credentials, publishing and production data are out of scope. The ledger is not a full static audit.",
    ""
  );
  return lines.join("\n");
}

// Vitest's JSON reporter does not include attempt diagnostics.
function createAttemptReporter(output) {
  return {
    onTestRunEnd(modules, errors) {
      const files = modules.map((module) => ({
        name: module.moduleId,
        cases: Array.from(module.children.allTests(), (entry) => ({
          title: entry.name,
          retryCount: entry.diagnostic()?.retryCount,
          repeatCount: entry.diagnostic()?.repeatCount,
          failedAsExpected: Boolean(entry.options.fails),
        })),
      }));
      writeFileSync(output, JSON.stringify({ files, errors: errors.length }), { flag: "wx" });
    },
  };
}

export { buildReport, createAttemptReporter, parseNode, parsePlaywright, parseVitest, renderMarkdown };
