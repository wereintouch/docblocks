// Shared fixture and stub harness for the release-recipe check: stubbed
// git / npm / npx binaries that record their argv and answer from a state
// directory, a disposable fixture repo (fake manifests, changesets and
// `.env`) with a private TMPDIR, and readers over the recorded state.
// A real registry, repo or git index is never reached.
//
// The stubs stand the release flow's git surface: `git status
// --porcelain --untracked-files=all` answers the fail-closed preflight from
// the fixture's pre-bump state (the `staged` / `changed` / `untracked`
// lists — the worktree's dirt; the raw `quoted` porcelain lines stand the
// quoted filename; no ignored file stands a line) and fails on
// `STUB_GIT_STATUS_EXIT`; `git ls-files` answers the tracked changesets
// (the `tracked` list); `git diff --cached` answers the staged set (the
// stub's `index` — the `add`'s records plus any prewritten concurrent
// path). The stub `changeset version` consumes the changesets and bumps
// the manifests' versions (the `STUB_CHANGESET_BUMP` list, or every
// package by default) the way a real bump would. An unhandled git command
// fails the stub, so a recipe regression never reads an unstubbed answer.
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
  status)
    # --porcelain --untracked-files=all stands the preflight's sight: the
    # pre-bump worktree's dirt (the staged's, the changed's, the untracked
    # non-ignored paths) plus the raw porcelain lines as given (the quoted
    # filename's stand). STUB_GIT_STATUS_EXIT stands the call's failure.
    if [ -n "$STUB_GIT_STATUS_EXIT" ]; then exit "$STUB_GIT_STATUS_EXIT"; fi
    sed 's/^/M  /' "$state/staged" 2>/dev/null
    sed 's/^/ M /' "$state/changed" 2>/dev/null
    sed 's/^/?? /' "$state/untracked" 2>/dev/null
    cat "$state/quoted" 2>/dev/null
    exit 0
    ;;
  ls-files)
    # '.changeset/*.md' stands the tracked changesets.
    cat "$state/tracked" 2>/dev/null
    ;;
  diff)
    if [ "$1" = "--cached" ]; then
      if [ -n "$STUB_GIT_DIFF_EXIT" ]; then exit "$STUB_GIT_DIFF_EXIT"; fi
      # The staged set: the add's records + the concurrent's pre-write.
      cat "$state/index" 2>/dev/null
      exit 0
    fi
    ;;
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
  *)
    echo "stub git: unhandled command: $*" >&2
    exit 9
    ;;
esac
exit 0
`,
  npm: String.raw`#!/bin/sh
state="$STUB_STATE"
printf 'npm %s\n' "$*" >> "$state/npm.log"
if [ "$1" = "run" ]; then
  cp package-lock.json "$state/lock-at-build.json"
  exit $?
fi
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
  for cs in .changeset/*.md; do
    [ "$cs" = ".changeset/README.md" ] || rm -f -- "$cs"
  done
  # The bump's effect on the manifests: a patch increment per targeted
  # package (the STUB_CHANGESET_BUMP list, or every package by default) —
  # the recipe's selection reads the before/after versions from here.
  targets=$STUB_CHANGESET_BUMP
  [ -n "$targets" ] || targets=$(ls -d packages/*/ 2>/dev/null | sed 's:/$::' | tr '\n' ' ')
  for p in $targets; do
    [ -f "$p/package.json" ] || continue
    v=$(node -p "require('./$p/package.json').version" 2>/dev/null) || continue
    # IFS-split the version: set -- gives major ($1), minor ($2), patch ($3)
    # without brace parameter expansions the raw template cannot carry.
    oldIFS=$IFS
    IFS=.
    set -- $v
    IFS=$oldIFS
    patch=$(( $3 + 1 ))
    sed -i "s/\"version\":\"$v\"/\"version\":\"$1.$2.$patch\"/" "$p/package.json" 2>/dev/null || true
  done
  case " $targets " in
    *' packages/core packages/react-ui '*)
      sed -i 's/"docblocks-core":"\^1\.2\.3"/"docblocks-core":"^1.2.4"/' packages/react-ui/package.json ;;
  esac
fi
exit 0
`,
};

const CORE = "packages/core";
const UI = "packages/react-ui";
const MANIFESTS = `${CORE}/package.json\n${UI}/package.json\n`;
const TRACKED = [".changeset/aaa.md", ".changeset/bbb note.md"];
const RETAINED = ".changeset/README.md";

// The disposable fixture repo: fake manifests + changesets + the stub state.
// `staged` / `changed` / `untracked` stand the pre-bump worktree's dirt (the
// preflight's `git status --porcelain --untracked-files=all` sight);
// `quoted` stands the raw porcelain lines (the quoted filename's stand).
const fixtures = [];
function fixture({ staged = "", changed = "", untracked = "", quoted = "", envFile = null, tracked = TRACKED } = {}) {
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
  const workspaces = {
    [CORE]: { name: "docblocks-core", version: "1.2.3" },
    [UI]: { name: "docblocks-react-ui", version: "4.5.6", peerDependencies: { "docblocks-core": "^1.2.3" } },
  };
  for (const [dir, manifest] of Object.entries(workspaces)) {
    mkdirSync(join(root, dir, "src"), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), `${JSON.stringify(manifest)}\n`);
    writeFileSync(join(root, dir, "CHANGELOG.md"), `# ${dir}\n`);
  }
  const packages = {
    "node_modules/docblocks-core": { resolved: CORE, link: true },
    "node_modules/react": { version: "19.0.0" },
    ...workspaces,
  };
  writeFileSync(join(root, "package-lock.json"), `${JSON.stringify({ lockfileVersion: 3, packages }, null, 2)}\n`);
  mkdirSync(join(root, ".changeset"));
  writeFileSync(join(root, ".changeset", "config.json"), "{}\n");
  writeFileSync(join(root, RETAINED), "# Changesets\n");
  for (const cs of tracked) writeFileSync(join(root, cs), '---\n"docblocks-core": patch\n---\n\nA note.\n');
  writeFileSync(join(state, "staged"), staged);
  writeFileSync(join(state, "changed"), changed);
  writeFileSync(join(state, "untracked"), untracked);
  writeFileSync(join(state, "quoted"), quoted);
  writeFileSync(join(state, "tracked"), `${[...tracked, RETAINED].join("\n")}\n`);
  if (envFile !== null) writeFileSync(join(root, ".env"), envFile);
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
