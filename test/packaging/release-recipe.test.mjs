#!/usr/bin/env node
// The release-recipe check for `scripts/release-publish.sh`: the recipe runs
// against stubbed git / npm / npx in a disposable fixture repo — no publish,
// no network, no real credential. The contract has four halves: the
// fail-closed preflight (the worktree's dirt — a staged or unstaged tracked
// change, or an untracked, non-ignored file anywhere, the root's build
// scripts and configs included — or the preflight's git failure — refuses
// before the bump or any publish); the token's single source (the
// environment's NPM_TOKEN wins over `.env`; the npmrc is a private temporary
// file, always removed, and every failure stops before the first publish
// call); the bump selection (a package is published only when its version
// actually changed over the bump); and the release commit's composition
// (the lockfile, exact per-package paths, and consumed changeset deletions;
// the rollback unstages only this run's paths).
//
// Usage: node test/packaging/release-recipe.test.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  CORE,
  TRACKED,
  UI,
  cleanupFixtures,
  fixture,
  git,
  log,
  noPublish,
  npmLog,
  npmrc,
  npmrcOf,
  read,
  runPublish,
  tmpLeftovers,
} from "./release-recipe-helpers.mjs";

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    failures += 1;
    console.error(`  ✗ ${msg}`);
  } else {
    console.log(`  ✓ ${msg}`);
  }
}

// --- 1. the token's single source -------------------------------------------
console.log("the token source and the fail-closed userconfig …");
{
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-env-only" });
  assert(res.code === 0, "the env-only run succeeds");
  assert(npmrc(fx).includes(npmrcOf("tok-env-only")), "the npmrc carries the env-only token");
  assert(npmLog(fx).includes("userconfig-mode 600"), "the npmrc is owner-only (600) at the first publish call");
  const publishes = npmLog(fx).filter((l) => l.includes("publish"));
  assert(
    publishes.some((l) => /--userconfig .*\/npmrc publish \.\/packages\/core$/.test(l)),
    "the core publish passes the exact path under a private npmrc"
  );
  assert(
    publishes.some((l) => /--userconfig .*\/npmrc publish \.\/packages\/react-ui$/.test(l)),
    "the react-ui publish passes the exact path under a private npmrc"
  );
  assert(tmpLeftovers(fx).length === 0, "the temporary userconfig directory is removed after the run");
  assert(
    git(fx).includes("commit -m chore(release): 1.2.4 and 4.5.7"),
    "the release commit carries both bumped versions"
  );
}
{
  const fx = fixture({ envFile: 'NPM_TOKEN="tok-file-only"\n' });
  const res = runPublish(fx);
  assert(res.code === 0, "the file-only run succeeds");
  assert(npmrc(fx).includes(npmrcOf("tok-file-only")), "the npmrc carries the .env token (file-only, quotes stripped)");
}
{
  const fx = fixture({ envFile: "NPM_TOKEN=tok-file-loser\n" });
  const res = runPublish(fx, { NPM_TOKEN: "tok-env-wins" });
  assert(res.code === 0, "the conflicting run succeeds");
  assert(npmrc(fx).includes(npmrcOf("tok-env-wins")), "the environment's token wins the conflict");
  assert(!npmrc(fx).includes("tok-file-loser"), "the losing .env token never reaches the npmrc");
}
{
  const fx = fixture();
  const res = runPublish(fx);
  assert(res.code !== 0, "the missing token fails the run");
  assert(res.stderr.includes("NPM_TOKEN is not set"), "the missing token's error names the fix");
  assert(noPublish(fx), "the missing token stops before the first publish call");
  assert(log(fx, "npx").length === 0, "the missing token stops before any side effect");
}
{
  const fx = fixture({ envFile: "NPM_TOKEN=tok-blocked\n" });
  // The temporary directory does not exist: the workdir has nowhere to go.
  const res = runPublish(fx, { TMPDIR: join(fx.root, "no-such-tmpdir") });
  assert(res.code !== 0, "the workdir creation failure fails the run");
  assert(res.stderr.includes("refusing to publish"), "the creation failure refuses before publishing");
  assert(noPublish(fx), "the creation failure stops before the first publish call");
  assert(!existsSync(join(fx.state, "commit.log")), "the creation failure never reaches the commit");
}
{
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-fail", STUB_NPM_PUBLISH_EXIT: "1" });
  assert(res.code !== 0, "a failing publish fails the run");
  assert(tmpLeftovers(fx).length === 0, "the temporary userconfig is removed even when the publish fails");
  assert(!existsSync(join(fx.state, "commit.log")), "a failing publish never reaches the commit");
}

// --- 2. the release commit's composition -------------------------------------
console.log("the release commit's composition …");
{
  const fx = fixture();
  const lockPath = join(fx.root, "package-lock.json");
  const expectedLock = JSON.parse(readFileSync(lockPath, "utf8"));
  const res = runPublish(fx, { NPM_TOKEN: "tok-commit" });
  const adds = git(fx).filter((l) => l.startsWith("add "));
  const pkgPaths = [CORE, UI].flatMap((p) => [`add -- ${p}/package.json`, `add -- ${p}/CHANGELOG.md`]);
  const expected = [...pkgPaths, "add -- package-lock.json", ...TRACKED.map((cs) => `add -- ${cs}`)];
  assert(res.code === 0, "the two-bump run succeeds");
  expectedLock.packages[CORE].version = "1.2.4";
  expectedLock.packages[UI].version = "4.5.7";
  expectedLock.packages[UI].peerDependencies["docblocks-core"] = "^1.2.4";
  const expectedLockBytes = `${JSON.stringify(expectedLock, null, 2)}\n`;
  assert(read(fx, "lock-at-build.json") === expectedLockBytes, "workspace versions and peer ranges match before build");
  assert(readFileSync(lockPath, "utf8") === expectedLockBytes, "the final lockfile preserves unrelated entries");
  assert(
    adds.length === expected.length && expected.every((e) => adds.includes(e)),
    `the staged set is exact (got: ${adds.join(" | ")})`
  );
  assert(!git(fx).some((l) => l.startsWith("reset ")), "the clean staged diff needs no reset");
}
{
  const fx = fixture();
  writeFileSync(join(fx.root, "package-lock.json"), '{"lockfileVersion":3,"packages":{}}\n');
  const res = runPublish(fx, { NPM_TOKEN: "tok-lock" });
  assert(res.code !== 0 && res.stderr.includes("lockfile"), "missing workspace lock metadata fails the release");
  assert(npmLog(fx).length === 0 && !existsSync(join(fx.state, "commit.log")), "lockfile failure stops before publish");
}
{
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-index", STUB_GIT_DIFF_EXIT: "128" });
  assert(res.code !== 0, "an unreadable staged diff stops the release commit");
  assert(!existsSync(join(fx.state, "commit.log")), "no commit is attempted with an unverified index");
}
{
  const fx = fixture();
  // Simulate another process staging a path after preflight.
  writeFileSync(join(fx.state, "index"), "concurrent/user-file.ts\n");
  const res = runPublish(fx, { NPM_TOKEN: "tok-guard" });
  assert(res.code !== 0, "an unexpected staged path fails the run");
  assert(res.stderr.includes("unexpected paths"), "the guard's error names the unexpected paths");
  assert(!existsSync(join(fx.state, "commit.log")), "the staged-diff guard stops before the commit");
  const resets = git(fx).filter((l) => l.startsWith("reset "));
  const expectedReset = [
    `reset -q -- ${CORE}/package.json`,
    `reset -q -- ${CORE}/CHANGELOG.md`,
    `reset -q -- ${UI}/package.json`,
    `reset -q -- ${UI}/CHANGELOG.md`,
    "reset -q -- package-lock.json",
    ...TRACKED.map((cs) => `reset -q -- ${cs}`),
  ];
  assert(
    resets.length === expectedReset.length && expectedReset.every((e) => resets.includes(e)),
    `the rollback unstages exactly this run's paths (got: ${resets.join(" | ")})`
  );
  assert(!resets.some((l) => !l.includes(" -- ")), "the rollback is scoped — no unscoped reset");
  const index = read(fx, "index");
  assert(index.includes("concurrent/user-file.ts"), "the unexpected staged path survives the rollback");
  assert(!index.includes(`${CORE}/package.json`), "this run's paths leave the index on the rollback");
}
{
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-none", STUB_CHANGESET_STATUS_EXIT: "1" });
  assert(res.code !== 0, "no bumped package fails the run");
  assert(res.stderr.includes("no package bumped"), "the no-bump error says so");
  assert(
    log(fx, "npx").some((l) => l.includes("status")) && !log(fx, "npx").some((l) => l.includes("version")),
    "the skipped bump runs the status check without the version"
  );
  assert(tmpLeftovers(fx).length === 0, "the no-bump run never creates the private userconfig");
}
{
  // A preexisting predictable-path userconfig must survive untouched: the
  // recipe never writes or deletes `.tmp/npmrc-publish`.
  const fx = fixture();
  mkdirSync(join(fx.root, ".tmp"), { recursive: true });
  writeFileSync(join(fx.root, ".tmp", "npmrc-publish"), "preexisting\n");
  const res = runPublish(fx, { NPM_TOKEN: "tok-preserve" });
  assert(res.code === 0, "the run succeeds beside a preexisting .tmp/npmrc-publish");
  assert(
    readFileSync(join(fx.root, ".tmp", "npmrc-publish"), "utf8") === "preexisting\n",
    "the preexisting file is preserved"
  );
}

// --- 3. the dirty worktree refuses before the bump ----------------------------
console.log("the dirty worktree's refusal …");
{
  // The dirty source marker: an untracked, non-ignored file inside a
  // published package. Its contents must not reach the artifact — the run
  // is refused before the bump, the build and the publish.
  const fx = fixture({ untracked: "packages/core/src/marker.ts\n" });
  writeFileSync(join(fx.root, "packages", "core", "src", "marker.ts"), 'export const MARKER = "dirty-source";\n');
  const res = runPublish(fx, { NPM_TOKEN: "tok-marker" });
  assert(res.code !== 0, "an untracked source file fails the preflight");
  assert(res.stderr.includes("the worktree is dirty"), "the dirty worktree's error says so");
  assert(res.stderr.includes("packages/core/src/marker.ts"), "the error names the dirty path");
  assert(log(fx, "npx").length === 0 && noPublish(fx), "the dirty input stops before the bump and the publish");
  assert(!existsSync(join(fx.state, "commit.log")), "the dirty input stops before the commit");
  assert(!npmLog(fx).some((l) => l.includes("marker")), "the marker never reaches a publish call");
}
// The same refusal stands the whole worktree: the package's and the
// changeset's dirty paths (the marker's stand, the note's consumption), the
// staged index, and the root's paths — the docs, the build config, the
// build script — escape no preflight's sight.
const DIRTY_CASES = [
  ["a tracked dirty source edit", { changed: "packages/core/src/stray.ts\n" }, "packages/core/src/stray.ts"],
  ["an untracked changeset note", { untracked: ".changeset/scratch.md\n" }, ".changeset/scratch.md"],
  ["a dirty changeset config", { changed: ".changeset/config.json\n" }, ".changeset/config.json"],
  ["a staged root doc", { staged: "README.md\n" }, "README.md"],
  ["a dirty root docs note", { changed: "docs/notes.md\n" }, "docs/notes.md"],
  ["a dirty root build config", { changed: "package.json\n" }, "package.json"],
  ["an untracked root build script", { untracked: "scripts/scratch.sh\n" }, "scripts/scratch.sh"],
];
for (const [label, option, path] of DIRTY_CASES) {
  const fx = fixture(option);
  const res = runPublish(fx, { NPM_TOKEN: "tok-dirty" });
  assert(res.code !== 0, `${label} fails the preflight`);
  assert(res.stderr.includes("the worktree is dirty"), `${label}: the dirty worktree's error says so`);
  assert(res.stderr.includes(path), `${label}: the error names the dirty path`);
  assert(
    log(fx, "npx").length === 0 &&
      noPublish(fx) &&
      !git(fx).some((l) => l.startsWith("add ") || l.startsWith("commit") || l.startsWith("reset ")),
    `${label} stops before the bump, the publish, the staging and the reset`
  );
}
{
  // A special filename: git status's porcelain quoting stands the raw line
  // (the quoted name's sight) — the whole-tree's check names it, no prefix
  // match stands the escape.
  const fx = fixture({ quoted: '?? "packages/core/src/we\\"ird.ts"\n' });
  const res = runPublish(fx, { NPM_TOKEN: "tok-quote" });
  assert(res.code !== 0, "a quoted dirty filename fails the preflight");
  assert(res.stderr.includes('we\\"ird.ts'), "the error names the quoted path");
  assert(log(fx, "npx").length === 0 && noPublish(fx), "the quoted name stops before the bump and the publish");
}
{
  // The preflight's git call fails (the git's absence, the lock's hold):
  // the run stands fail-closed — refused before the first side effect.
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-gitfail", STUB_GIT_STATUS_EXIT: "128" });
  assert(res.code !== 0, "the preflight's git failure fails the run");
  assert(res.stderr.includes("refusing to publish"), "the git failure's error refuses the run");
  assert(log(fx, "npx").length === 0 && noPublish(fx), "the git failure stops before the bump and the publish");
}

// --- 4. the bump selection: the actual version delta --------------------------
console.log("the bump selection …");
{
  // Only core's version changes over the bump: core is published, the
  // neighbor (no version delta) is not.
  const fx = fixture();
  const res = runPublish(fx, { NPM_TOKEN: "tok-partial", STUB_CHANGESET_BUMP: CORE });
  assert(res.code === 0, "the partial-bump run succeeds");
  assert(
    npmLog(fx).some((l) => /publish \.\/packages\/core$/.test(l)),
    "the version-delta package is published"
  );
  assert(!npmLog(fx).some((l) => l.includes("react-ui")), "the no-delta neighbor is not published");
  assert(git(fx).includes("commit -m chore(release): 1.2.4"), "the release commit carries only the bumped version");
  const adds = git(fx).filter((l) => l.startsWith("add "));
  assert(
    adds.includes(`add -- ${CORE}/package.json`) &&
      adds.includes(`add -- ${CORE}/CHANGELOG.md`) &&
      !adds.includes(`add -- ${UI}/package.json`),
    `the staged set covers only the bumped package (got: ${adds.join(" | ")})`
  );
}
{
  // A description-only (version-neutral) dirty neighbor manifest: the
  // preflight refuses before the bump — the neighbor stands no publish.
  const fx = fixture({ changed: `${UI}/package.json\n` });
  writeFileSync(
    join(fx.root, UI, "package.json"),
    `${JSON.stringify({ name: "react-ui", version: "4.5.6", description: "a local, uncommitted description edit" })}\n`
  );
  const res = runPublish(fx, { NPM_TOKEN: "tok-desc" });
  assert(res.code !== 0, "a dirty neighbor manifest fails the preflight");
  assert(res.stderr.includes(`${UI}/package.json`), "the error names the dirty manifest");
  assert(noPublish(fx), "the description-only neighbor stands no publish");
  assert(log(fx, "npx").length === 0, "the dirty manifest stops before the bump");
}

cleanupFixtures();
console.log(failures ? `\n${failures} release-recipe check(s) failed` : "\nrelease-recipe: all checks passed");
process.exit(failures ? 1 : 0);
