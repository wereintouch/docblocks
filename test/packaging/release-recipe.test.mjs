#!/usr/bin/env node
// The release-recipe check for `scripts/release-publish.sh`: the recipe runs
// against stubbed git / npm / npx in a disposable fixture repo — no publish,
// no network, no real credential. The contract has three halves: the
// fail-closed preflight (a nonempty index refuses before the bump or any
// publish); the token's single source (the environment's NPM_TOKEN wins over
// `.env`; the npmrc is a private temporary file, always removed, and every
// failure stops before the first publish call); and the release commit's
// composition (exact per-package paths plus the intended changeset
// deletions; the rollback unstages only this run's paths).
//
// Usage: node test/packaging/release-recipe.test.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  CORE,
  MANIFESTS,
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
  const fx = fixture({ changed: MANIFESTS });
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
  assert(git(fx).includes("commit -m chore(release): 1.2.3 and 4.5.6"), "the release commit carries both versions");
}
{
  const fx = fixture({ changed: MANIFESTS, envFile: 'NPM_TOKEN="tok-file-only"\n' });
  const res = runPublish(fx);
  assert(res.code === 0, "the file-only run succeeds");
  assert(npmrc(fx).includes(npmrcOf("tok-file-only")), "the npmrc carries the .env token (file-only, quotes stripped)");
}
{
  const fx = fixture({ changed: MANIFESTS, envFile: "NPM_TOKEN=tok-file-loser\n" });
  const res = runPublish(fx, { NPM_TOKEN: "tok-env-wins" });
  assert(res.code === 0, "the conflicting run succeeds");
  assert(npmrc(fx).includes(npmrcOf("tok-env-wins")), "the environment's token wins the conflict");
  assert(!npmrc(fx).includes("tok-file-loser"), "the losing .env token never reaches the npmrc");
}
{
  const fx = fixture({ changed: MANIFESTS });
  const res = runPublish(fx);
  assert(res.code !== 0, "the missing token fails the run");
  assert(res.stderr.includes("NPM_TOKEN is not set"), "the missing token's error names the fix");
  assert(noPublish(fx), "the missing token stops before the first publish call");
  assert(log(fx, "npx").length === 0, "the missing token stops before any side effect");
}
{
  const fx = fixture({ changed: MANIFESTS, envFile: "NPM_TOKEN=tok-blocked\n" });
  // The temporary directory does not exist: the userconfig has nowhere to go.
  const res = runPublish(fx, { TMPDIR: join(fx.root, "no-such-tmpdir") });
  assert(res.code !== 0, "the userconfig creation failure fails the run");
  assert(res.stderr.includes("refusing to publish"), "the creation failure refuses before publishing");
  assert(noPublish(fx), "the creation failure stops before the first publish call");
  assert(!existsSync(join(fx.state, "commit.log")), "the creation failure never reaches the commit");
}
{
  const fx = fixture({ changed: MANIFESTS });
  const res = runPublish(fx, { NPM_TOKEN: "tok-fail", STUB_NPM_PUBLISH_EXIT: "1" });
  assert(res.code !== 0, "a failing publish fails the run");
  assert(tmpLeftovers(fx).length === 0, "the temporary userconfig is removed even when the publish fails");
  assert(!existsSync(join(fx.state, "commit.log")), "a failing publish never reaches the commit");
}

// --- 2. the release commit's composition -------------------------------------
console.log("the release commit's composition …");
{
  // Two bumped manifests plus an unrelated unstaged edit in the first
  // package: the commit must not carry the stray edit.
  const fx = fixture({ changed: `packages/core/src/stray.ts\n${MANIFESTS}.changeset/config.json\n` });
  writeFileSync(join(fx.root, ".changeset", "scratch.md"), '---\n"docblocks-core": patch\n---\n\nUntracked scratch.\n');
  const res = runPublish(fx, { NPM_TOKEN: "tok-commit" });
  const adds = git(fx).filter((l) => l.startsWith("add "));
  const pkgPaths = [CORE, UI].flatMap((p) => [`add -- ${p}/package.json`, `add -- ${p}/CHANGELOG.md`]);
  const expected = pkgPaths.concat(TRACKED.map((cs) => `add -- ${cs}`));
  assert(res.code === 0, "the two-bump run succeeds");
  assert(
    adds.length === expected.length && expected.every((e) => adds.includes(e)),
    `the staged set is exact (got: ${adds.join(" | ")})`
  );
  assert(
    !git(fx).some((l) => l === `add -- ${CORE}` || l === "add -- .changeset"),
    "no bare package or .changeset directory is staged"
  );
  assert(
    !git(fx).some((l) => l.includes("stray.ts") || l.includes("config.json") || l.includes("scratch.md")),
    "the stray edit, the config and the untracked changeset stay out of the index"
  );
  assert(!git(fx).includes("reset -q"), "the clean staged diff needs no reset");
}
{
  const fx = fixture({ changed: MANIFESTS });
  // A path staged by another process: present in the stub index from the
  // start, never added by this run.
  writeFileSync(join(fx.state, "index"), "concurrent/user-file.ts\n");
  const res = runPublish(fx, { NPM_TOKEN: "tok-guard", STUB_UNEXPECTED: "concurrent/user-file.ts" });
  assert(res.code !== 0, "an unexpected staged path fails the run");
  assert(res.stderr.includes("unexpected paths"), "the guard's error names the unexpected paths");
  assert(!existsSync(join(fx.state, "commit.log")), "the staged-diff guard stops before the commit");
  const resets = git(fx).filter((l) => l.startsWith("reset "));
  const expectedReset = [
    `reset -q -- ${CORE}/package.json`,
    `reset -q -- ${CORE}/CHANGELOG.md`,
    `reset -q -- ${UI}/package.json`,
    `reset -q -- ${UI}/CHANGELOG.md`,
  ];
  assert(
    expectedReset.every((e) => resets.includes(e)),
    `the rollback unstages exactly this run's paths (got: ${resets.join(" | ")})`
  );
  assert(!resets.some((l) => !l.includes(" -- ")), "the rollback is scoped — no unscoped reset");
  const index = read(fx, "index");
  assert(index.includes("concurrent/user-file.ts"), "the unexpected staged path survives the rollback");
  assert(!index.includes(`${CORE}/package.json`), "this run's paths leave the index on the rollback");
}
{
  const fx = fixture({ changed: MANIFESTS, dirtyIndex: true });
  const res = runPublish(fx, { NPM_TOKEN: "tok-dirty" });
  assert(res.code !== 0, "a non-empty index fails the preflight");
  assert(res.stderr.includes("the index is not empty"), "the dirty index's error says so");
  assert(log(fx, "npx").length === 0 && noPublish(fx), "the dirty index stops before the bump and the publish");
  assert(
    !git(fx).some((l) => l.startsWith("add ") || l.startsWith("commit") || l.startsWith("reset ")),
    "the dirty index stops before staging and before any reset"
  );
}
{
  const fx = fixture({ changed: "" });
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
  const fx = fixture({ changed: MANIFESTS });
  mkdirSync(join(fx.root, ".tmp"), { recursive: true });
  writeFileSync(join(fx.root, ".tmp", "npmrc-publish"), "preexisting\n");
  const res = runPublish(fx, { NPM_TOKEN: "tok-preserve" });
  assert(res.code === 0, "the run succeeds beside a preexisting .tmp/npmrc-publish");
  assert(
    readFileSync(join(fx.root, ".tmp", "npmrc-publish"), "utf8") === "preexisting\n",
    "the preexisting file is preserved"
  );
}

cleanupFixtures();
console.log(failures ? `\n${failures} release-recipe check(s) failed` : "\nrelease-recipe: all checks passed");
process.exit(failures ? 1 : 0);
