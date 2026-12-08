// Shared fixture and stub harness for the release-recipe check: stubbed
// git / npm / npx binaries that record their argv and answer from a state
// directory, a disposable fixture repo (fake manifests, changesets and
// `.env`) with a private TMPDIR, and readers over the recorded state.
// A real registry, repo or git index is never reached.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const releaseScript = join(resolve(here, "..", ".."), "scripts", "release-publish.sh");

// The stubs: git / npm / npx record their argv and answer from the fixture's
// state dir; a real registry, repo or index is never reached.
const STUBS = {
  git: String.raw`#!/bin/sh
state="$STUB_STATE"
printf 'git %s\n' "$*" >> "$state/git.log"
cmd="$1"; shift
case "$cmd" in
  ls-files) cat "$state/tracked" 2>/dev/null ;;
  diff)
    if [ "$1" = "--cached" ]; then
      if [ "$2" = "--quiet" ]; then
        [ -f "$state/index-dirty" ] && exit 1
        exit 0
      fi
      cat "$state/index" 2>/dev/null
      [ -n "$STUB_UNEXPECTED" ] && printf '%s\n' "$STUB_UNEXPECTED"
      exit 0
    fi
    cat "$state/changed" 2>/dev/null ;;
  add)
    [ "$1" = "--" ] && shift
    printf '%s\n' "$@" >> "$state/index" ;;
  reset)
    # Scoped reset: drop only the listed paths from the stub index.
    [ "$1" = "-q" ] && shift
    [ "$1" = "--" ] && shift
    for p in "$@"; do
      grep -vxF "$p" "$state/index" > "$state/index.tmp" 2>/dev/null || true
      mv "$state/index.tmp" "$state/index"
    done
    ;;
  commit) printf '%s\n' "$*" >> "$state/commit.log" ;;
esac
exit 0
`,
  npm: String.raw`#!/bin/sh
state="$STUB_STATE"
printf 'npm %s\n' "$*" >> "$state/npm.log"
if [ "$1" = "run" ]; then exit 0; fi
if [ "$1" = "--userconfig" ]; then
  cfg="$2"; shift 2
  if [ -f "$cfg" ]; then
    mode=$(stat -c '%a' "$cfg" 2>/dev/null) || mode=$(stat -f '%Lp' "$cfg" 2>/dev/null) || exit 1
    printf 'userconfig-mode %s\n' "$mode" >> "$state/npm.log"
    cp "$cfg" "$state/npmrc-captured"
  else
    printf 'userconfig-missing\n' >> "$state/npm.log"
  fi
  if [ -n "$STUB_NPM_PUBLISH_EXIT" ]; then exit "$STUB_NPM_PUBLISH_EXIT"; fi
fi
exit 0
`,
  npx: String.raw`#!/bin/sh
state="$STUB_STATE"
printf 'npx %s\n' "$*" >> "$state/npx.log"
if [ "$1" = "changeset" ] && [ "$2" = "status" ]; then
  if [ -n "$STUB_CHANGESET_STATUS_EXIT" ]; then exit "$STUB_CHANGESET_STATUS_EXIT"; fi
  exit 0
fi
if [ "$1" = "changeset" ] && [ "$2" = "version" ]; then
  rm -f .changeset/*.md 2>/dev/null
fi
exit 0
`,
};

const CORE = "packages/core";
const UI = "packages/react-ui";
const MANIFESTS = `${CORE}/package.json\n${UI}/package.json\n`;
const TRACKED = [".changeset/aaa.md", ".changeset/bbb.md"];

// The disposable fixture repo: fake manifests + changesets + the stub state.
const fixtures = [];
function fixture({ changed = "", envFile = null, dirtyIndex = false, tracked = TRACKED } = {}) {
  const root = mkdtempSync(join(tmpdir(), "docblocks-release-"));
  const state = join(root, ".stub-state");
  const stubs = join(root, ".stubs");
  mkdirSync(state);
  mkdirSync(stubs);
  mkdirSync(join(root, ".tmpdir"));
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(stubs, name), body);
    chmodSync(join(stubs, name), 0o755);
  }
  for (const [dir, version] of [
    [CORE, "1.2.3"],
    [UI, "4.5.6"],
  ]) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), `${JSON.stringify({ name: dir.split("/")[1], version })}\n`);
    writeFileSync(join(root, dir, "CHANGELOG.md"), `# ${dir}\n`);
  }
  mkdirSync(join(root, ".changeset"));
  writeFileSync(join(root, ".changeset", "config.json"), "{}\n");
  for (const cs of tracked) writeFileSync(join(root, cs), '---\n"docblocks-core": patch\n---\n\nA note.\n');
  writeFileSync(join(state, "changed"), changed);
  writeFileSync(join(state, "tracked"), tracked.length ? `${tracked.join("\n")}\n` : "");
  if (envFile !== null) writeFileSync(join(root, ".env"), envFile);
  if (dirtyIndex) writeFileSync(join(state, "index-dirty"), "");
  fixtures.push(root);
  return { root, state, stubs };
}

function runPublish(fx, extraEnv = {}) {
  try {
    const stdout = execFileSync("sh", [releaseScript], {
      cwd: fx.root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: `${fx.stubs}:${process.env.PATH}`,
        HOME: fx.root,
        STUB_STATE: fx.state,
        TMPDIR: join(fx.root, ".tmpdir"),
        ...extraEnv,
      },
    });
    return { code: 0, stdout, stderr: "" };
  } catch (error) {
    return { code: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
  }
}

const read = (fx, name) => (existsSync(join(fx.state, name)) ? readFileSync(join(fx.state, name), "utf8") : "");
// The stub records every call with the command name's prefix; the readers
// return the tool's own argv lines.
const log = (fx, name) => read(fx, `${name}.log`).trim().split("\n").filter(Boolean);
const git = (fx) => log(fx, "git").map((l) => l.slice("git ".length));
const npmLog = (fx) => log(fx, "npm");
const npmrc = (fx) => read(fx, "npmrc-captured");
const tmpLeftovers = (fx) => readdirSync(join(fx.root, ".tmpdir"));
const npmrcOf = (token) => `//registry.npmjs.org/:_authToken=${token}`;
const noPublish = (fx) => !npmLog(fx).some((l) => l.includes("publish"));

function cleanupFixtures() {
  for (const root of fixtures) rmSync(root, { recursive: true, force: true });
}

export {
  CORE,
  MANIFESTS,
  TRACKED,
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
  UI,
};
