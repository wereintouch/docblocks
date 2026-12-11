#!/bin/sh
# `make publish`'s release flow: the version bump + the build + the npm
# publish over the bumped packages + the release commit.
#
# Fail-closed contract: the run refuses BEFORE any side effect when the
# worktree stands dirty — a staged or unstaged tracked change, or an
# untracked, non-ignored file anywhere in the tree (the root's build scripts
# and configs included) — when the preflight's git call fails, or when the
# token cannot be resolved, so no partial state survives a refusal. The build
# and the publish read the working tree and the bump consumes the changesets,
# so a dirty path would reach the artifact or be consumed without being
# committed into the release.
#
# Bump-selection contract: a package is published only when its version
# actually changed over the bump (the versions read from the clean tree
# before and after `changeset version`) — not on any manifest diff. A
# metadata-only manifest change stands no publish.
#
# Token contract: the environment's NPM_TOKEN wins over the gitignored
# `.env`; the one resolved value stands both the presence check and the
# userconfig, so the checked token is the published one. The userconfig is
# a unique directory from `mktemp` (private by construction, mode 700)
# holding an owner-only (600) file; the exit trap deletes only that
# directory, never a preexisting path. A resolution or creation failure
# stops the script before the first `npm publish` call.
#
# Commit contract: only exact release paths are staged — per bumped package,
# `package.json` and `CHANGELOG.md`, plus an updated root lockfile and the
# deletions of tracked changesets consumed by the bump. Every staged
# path is verified against that exact intended set (not a pattern); an
# unexpected path aborts the release and unstages only this run's exact
# paths, leaving any concurrent staged content untouched.
set -eu

# --- refuse a dirty worktree before the bump, the build or the publish ------
# The build and the publish read the working tree — the packages' and the
# root's build scripts and configs; the bump consumes .changeset/. Any
# staged or unstaged tracked change, or an untracked, non-ignored file,
# anywhere in the tree would reach the artifact (or the bump's outcome)
# without being committed — refuse before the first side effect. The check
# is the whole status (no path filter), so a dirty root path and a quoted
# filename escape nothing; git status lists no ignored file. Fail-closed:
# the preflight's git failure refuses the run rather than crashing into it.
status_out=$(git status --porcelain --untracked-files=all) || {
  echo "publish: the preflight's git status failed — refusing to publish" >&2
  exit 1
}
if [ -n "$status_out" ]; then
  echo "publish: the worktree is dirty — commit or remove the changes before publishing:" >&2
  printf '%s\n' "$status_out" >&2
  exit 1
fi

# --- the token: the environment wins over .env, one resolved source ---------
token="${NPM_TOKEN:-}"
if [ -z "$token" ] && [ -f .env ]; then
  token=$(awk '/^NPM_TOKEN=/ { sub(/^NPM_TOKEN=/, ""); print; exit }' .env | tr -d "\"'" | tr -d " \t")
fi
if [ -z "$token" ]; then
  echo "publish: NPM_TOKEN is not set — put NPM_TOKEN=<token> into .env (template: .env.example) or export NPM_TOKEN" >&2
  exit 1
fi

# The tracked pending changesets, captured before the bump consumes them:
# the release commit stages exactly these deletions.
tracked=$(git ls-files -- '.changeset/*.md')
pending_changesets=$(printf '%s\n' "$tracked" | while IFS= read -r cs; do
  if [ -f "$cs" ]; then printf '%s\n' "$cs"; fi
done)

# The private workdir (the version snapshot + the npmrc): created before
# the bump, removed by the EXIT trap. The trap deletes only this run's
# mktemp directory — never a preexisting path.
if ! workdir=$(mktemp -d "${TMPDIR:-/tmp}/docblocks-release.XXXXXX"); then
  echo "publish: cannot create the private workdir — refusing to publish" >&2
  exit 1
fi
trap 'rm -rf -- "$workdir" 2>/dev/null || true' EXIT

# The pre-bump versions: the clean preflight above stands worktree == HEAD,
# so these are the HEAD versions the bump starts from.
: > "$workdir/before-versions"
for p in packages/*/; do
  p="${p%/}"
  [ -f "$p/package.json" ] || continue
  printf '%s|%s\n' "$p" "$(node -p "require('./$p/package.json').version")" >> "$workdir/before-versions"
done

if npx changeset status >/dev/null 2>&1; then
  npx changeset version
else
  echo "publish: no pending changesets — skipping the version bump"
fi

# A package is bumped only when its version actually changed over the bump —
# not on any manifest diff (a metadata-only change stands no publish).
bumped=$(
  for p in packages/*/; do
    p="${p%/}"
    [ -f "$p/package.json" ] || continue
    before=$(awk -F '|' -v p="$p" '$1 == p { print $2; exit }' "$workdir/before-versions")
    after=$(node -p "require('./$p/package.json').version")
    if [ -n "$before" ] && [ "$before" != "$after" ]; then
      printf '%s\n' "$p"
    fi
  done
)
if [ -z "$bumped" ]; then
  echo "publish: no package bumped — nothing to publish" >&2
  exit 1
fi

# Changesets updates manifests but not the npm lockfile. Mirror the release
# metadata without resolving or installing dependencies.
if ! lock_changed=$(node --input-type=module - $bumped <<'JS'
import { readFileSync, writeFileSync } from "node:fs";

const lockPath = "package-lock.json";
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const lock = readJson(lockPath);
if (lock.lockfileVersion !== 3) throw new Error("Expected an npm v3 lockfile");

let changed = false;
for (const path of process.argv.slice(2)) {
  const manifest = readJson(`${path}/package.json`);
  const entry = lock.packages?.[path];
  if (!entry || (entry.name !== undefined && entry.name !== manifest.name)) {
    throw new Error(`Missing lockfile entry for ${path}`);
  }
  if (entry.version !== manifest.version) {
    entry.version = manifest.version;
    changed = true;
  }
  for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (!lock.packages[`node_modules/${name}`]?.link || entry.peerDependencies?.[name] === range) continue;
    (entry.peerDependencies ??= {})[name] = range;
    changed = true;
  }
}
if (changed) {
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  console.log("yes");
}
JS
); then
  echo "publish: cannot sync the lockfile — refusing to publish" >&2
  exit 1
fi

npm run build

# --- publish: a private mktemp userconfig stands fail-closed, then the loop --
npmrc="$workdir/npmrc"
if ! (umask 077; printf '//registry.npmjs.org/:_authToken=%s\n' "$token" > "$npmrc"); then
  echo "publish: cannot write $npmrc — refusing to publish" >&2
  exit 1
fi
st=0
for p in $bumped; do
  echo "publishing $p"
  npm --userconfig "$npmrc" publish "./$p" || st=1
done
if [ "$st" -ne 0 ]; then
  exit 1
fi

# --- the release commit: the exact intended set, verified by exact names ----
# Every staged path is recorded here; the verification and the rollback below
# work off this list, not off patterns.
add() {
  git add -- "$1"
  printf '%s\n' "$1" >> "$workdir/staged"
}
for p in $bumped; do
  add "$p/package.json"
  if [ -e "$p/CHANGELOG.md" ]; then
    add "$p/CHANGELOG.md"
  fi
done
if [ "$lock_changed" = yes ]; then add package-lock.json; fi
printf '%s\n' "$pending_changesets" | while IFS= read -r cs; do
  if [ -n "$cs" ] && [ ! -e "$cs" ]; then add "$cs"; fi
done
if ! git diff --cached --name-only > "$workdir/index-paths"; then
  echo "publish: cannot verify the staged paths — refusing to commit" >&2
  exit 1
fi
# grep returns 1 for an exact match of the entire index against the allowlist.
prune_status=0
grep -vxFf "$workdir/staged" "$workdir/index-paths" > "$workdir/unexpected" || prune_status=$?
if [ "$prune_status" -gt 1 ]; then
  echo "publish: cannot compare the staged paths — refusing to commit" >&2
  exit 1
fi
if [ -s "$workdir/unexpected" ]; then
  # Unstage only this run's exact paths: an unexpected or concurrently staged
  # path survives the rollback untouched.
  while IFS= read -r p; do
    git reset -q -- "$p"
  done < "$workdir/staged"
  echo "publish: the staged diff carries unexpected paths — this run's paths were unstaged:" >&2
  cat "$workdir/unexpected" >&2
  echo "publish: commit the version bump manually" >&2
  exit 1
fi

versions=$(for p in $bumped; do node -p "require('./$p/package.json').version"; done)
joined=$(printf '%s\n' "$versions" | awk 'NR>1 { printf " and " } { printf "%s", $0 }')
git commit -m "chore(release): $joined"
