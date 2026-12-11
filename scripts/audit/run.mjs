import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { networkInterfaces } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

import { buildReport, parseNode, parsePlaywright, parseVitest, renderMarkdown } from "./report.mjs";
import { SCENARIOS } from "./scenarios.mjs";

const ROOT = process.cwd();
const WORKSPACES = ["packages/core", "packages/react-ui", "apps/playground"];
const BROWSER_FILES = "test/e2e/";
const NODE_FILES = "test/packaging/";
const COMMAND_TIMEOUT_MS = 300_000;

const RUN_VITEST = `
import { pathToFileURL } from "node:url";
import { startVitest } from "vitest/node";
const [reporterPath, outputFile, attemptsFile, ...include] = process.argv.slice(1);
const { createAttemptReporter } = await import(pathToFileURL(reporterPath));
await startVitest([], {
  run: true, config: "vitest.config.ts", maxWorkers: 2, retry: 0, allowOnly: false, cache: false,
  include, reporters: [["json", { outputFile }], createAttemptReporter(attemptsFile)],
});
`.trim();

const PROBE_CHROMIUM = `
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ headless: true });
try { console.log("CHROMIUM_VERSION=" + browser.version()); } finally { await browser.close(); }
`.trim();

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function runCommand(dir, id, cwd, args, settings = {}) {
  const log = `evidence/${id}.log`;
  const argv = [process.execPath, ...args];
  const fd = openSync(join(dir, log), "wx");
  try {
    const env = {
      ...process.env,
      CI: "1",
      NODE_OPTIONS: "",
      NODE_PATH: "",
      npm_config_offline: "true",
      npm_config_update_notifier: "false",
      ...settings.env,
    };
    delete env.PWDEBUG;
    delete env.DOCBLOCKS_RELAY_HOST;
    delete env.DOCBLOCKS_RELAY_TOKEN;
    const result = spawnSync(argv[0], args, {
      shell: false,
      cwd,
      env,
      stdio: ["ignore", fd, fd],
      timeout: COMMAND_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    return {
      id,
      cwd: relative(ROOT, cwd) || ".",
      argv,
      exitCode: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      log,
      ...settings.artifacts,
      ...(settings.env ? { env: settings.env } : {}),
    };
  } finally {
    closeSync(fd);
  }
}

function collect(paths, command, parse) {
  try {
    return { paths, command, ...parse() };
  } catch (error) {
    return { paths, command, files: new Map(), reason: `Execution evidence unavailable: ${error.message}` };
  }
}

function runVitest(dir, workspace, paths) {
  const id = workspace.split("/").at(-1);
  const evidence = `evidence/${id}.json`;
  const attempts = `evidence/${id}-attempts.json`;
  const args = [
    "--input-type=module",
    "--eval",
    RUN_VITEST,
    "--",
    join(ROOT, "scripts/audit/report.mjs"),
    join(dir, evidence),
    join(dir, attempts),
    ...paths.map((path) => path.slice(workspace.length + 1)),
  ];
  const command = runCommand(dir, id, join(ROOT, workspace), args, { artifacts: { evidence, attempts } });
  return collect(paths, command, () => parseVitest(ROOT, readJson(join(dir, evidence)), readJson(join(dir, attempts))));
}

function runBrowser(dir, paths, metadata) {
  const probe = runCommand(dir, "chromium-version", ROOT, ["--input-type=module", "--eval", PROBE_CHROMIUM]);
  const probeOutput = readFileSync(join(dir, probe.log), "utf8");
  const version = /^CHROMIUM_VERSION=(\S+)$/m.exec(probeOutput)?.[1];
  if (probe.exitCode !== 0 || !version) {
    return [{ paths, command: probe, reason: "The installed headless Chromium could not be launched or identified" }];
  }
  metadata.browser = `${version} (Playwright Browser.version() in headless Chromium)`;
  const evidence = "evidence/chromium.json";
  const exact = paths.map((path) => `^${resolve(ROOT, path).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  const command = runCommand(
    dir,
    "chromium",
    ROOT,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "--config=playwright.config.ts",
      "--project=chromium",
      "--retries=0",
      "--repeat-each=1",
      "--workers=2",
      "--forbid-only",
      "--fail-on-flaky-tests",
      "--global-timeout=240000",
      "--reporter=json",
      "--output",
      join(dir, "evidence/browser-output"),
      ...exact,
    ],
    {
      artifacts: { evidence },
      env: {
        PLAYWRIGHT_JSON_OUTPUT_FILE: join(dir, evidence),
        PLAYWRIGHT_REUSE_SERVER: "false",
        DOCBLOCKS_PORT: "40190",
        DOCBLOCKS_RELAY_PORT: "40191",
      },
    }
  );
  return [
    { paths: [], command: probe },
    collect(paths, command, () => parsePlaywright(ROOT, readJson(join(dir, evidence)))),
  ];
}

function runPackaging(dir, path) {
  const id = path.endsWith("/packaging.test.mjs") ? "packaging" : "import-boundaries";
  const env = { DOCBLOCKS_AUDIT_OFFLINE: "1" };
  const command = runCommand(dir, id, ROOT, [path], { env });
  return collect([path], command, () => ({
    markers: true,
    ...parseNode(path, readFileSync(join(dir, command.log), "utf8")),
  }));
}

function execute(dir, metadata) {
  mkdirSync(join(dir, "evidence"));
  const paths = [...new Set(SCENARIOS.flatMap(({ files }) => files.map(({ path }) => path)))];
  return [
    ...WORKSPACES.map((workspace) =>
      runVitest(
        dir,
        workspace,
        paths.filter((path) => path.startsWith(`${workspace}/`))
      )
    ),
    ...runBrowser(
      dir,
      paths.filter((path) => path.startsWith(BROWSER_FILES)),
      metadata
    ),
    ...paths.filter((path) => path.startsWith(NODE_FILES)).map((path) => runPackaging(dir, path)),
  ];
}

function prepareMetadata(sha, reason) {
  const metadata = { sha, node: process.version, playwright: null, browser: null, packages: {}, blockedReason: reason };
  if (!reason) {
    try {
      if (
        !process.env.AUDIT_HOST_NET ||
        process.env.AUDIT_HOST_NET === readlinkSync("/proc/self/ns/net") ||
        Object.keys(networkInterfaces()).join() !== "lo"
      ) {
        throw new Error("A dedicated loopback-only network namespace is required; run make audit-local");
      }
      if (realpathSync(resolve(ROOT, "scripts/audit/run.mjs")) !== import.meta.filename) {
        throw new Error("Run from the root of the prepared snapshot");
      }
      for (const workspace of WORKSPACES.slice(0, 2)) {
        const { name, version } = readJson(join(ROOT, workspace, "package.json"));
        metadata.packages[name] = version;
        if (!existsSync(join(ROOT, workspace, "dist/index.mjs")))
          throw new Error(`Missing built ${workspace}/dist/index.mjs`);
      }
      metadata.playwright = readJson(join(ROOT, "node_modules/@playwright/test/package.json")).version;
      if (!existsSync(join(ROOT, "node_modules/vitest/package.json"))) throw new Error("Missing installed Vitest");
    } catch (error) {
      metadata.blockedReason = error.message;
    }
  }
  metadata.method = metadata.blockedReason
    ? "Blocked preflight; report only, with no tests, browser launch, or network activity"
    : "Caller-supplied SHA and loopback-only isolation; exact source/workspace test files, Chromium on built packages, zero retries, and offline archive consumer";
  return metadata;
}

function main(args, env) {
  const dir = env.AUDIT_RESULT_DIR;
  const sha = env.AUDIT_SHA;
  if (!dir || !isAbsolute(dir) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha ?? "")) {
    throw new Error("Set AUDIT_RESULT_DIR to an absolute unique directory and AUDIT_SHA to a full commit SHA");
  }
  if (args.length && (args.length !== 2 || args[0] !== "--blocked" || !args[1].trim())) {
    throw new Error("Usage: node scripts/audit/run.mjs [--blocked 'reason']");
  }
  mkdirSync(dir, { recursive: true });
  if (["report.json", "report.md", "evidence"].some((name) => existsSync(join(dir, name)))) {
    throw new Error("Audit results must not reuse a run directory");
  }
  const metadata = prepareMetadata(sha, args[1] ?? null);
  const batches = metadata.blockedReason ? [] : execute(dir, metadata);
  const report = buildReport(metadata, SCENARIOS, batches);
  writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  writeFileSync(join(dir, "report.md"), renderMarkdown(report), { flag: "wx" });
  process.exitCode = report.passed ? 0 : 1;
}

try {
  main(process.argv.slice(2), process.env);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
