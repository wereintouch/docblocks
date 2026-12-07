#!/bin/sh
# `make publish`'s release flow: the version bump + the build + the npm
# publish over the bumped packages + the release commit.
#
# Fail-closed contract: the run refuses BEFORE any side effect when the git
# index is nonempty or the token cannot be resolved, so no partial state
# survives a refusal.
#
# Token contract: the environment's NPM_TOKEN wins over the gitignored
# `.env`; the one resolved value stands both the presence check and the
# userconfig, so the checked token is the published one. The userconfig is a
# unique directory from `mktemp` (private by construction, mode 700) holding
# an owner-only (600) file; the exit trap deletes only that directory, never
# a preexisting path. A resolution or creation failure stops the script
# before the first `npm publish` call.
#
# Commit contract: only exact release paths are staged — per bumped package,
# `package.json` and `CHANGELOG.md`, plus the deletions of the tracked
# changeset files present before the bump and gone after it. Every staged
# path is verified against that exact intended set (not a pattern); an
# unexpected path aborts the release and unstages only this run's exact
# paths, leaving any concurrent staged content untouched.
set -eu

# --- refuse a nonempty index before the bump, the build or the publish -------
if ! git diff --cached --quiet; then
  echo "publish: the index is not empty — commit or reset it before publishing" >&2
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

if npx changeset status >/dev/null 2>&1; then
  npx changeset version
else
  echo "publish: no pending changesets — skipping the version bump"
fi

# One package path per line; the word-splitting over $bumped below is
# deliberate.
bumped=$(git diff --name-only | grep -E '^packages/[^/]+/package\.json$' | cut -d/ -f1-2 | sort -u || true)
if [ -z "$bumped" ]; then
  echo "publish: no package bumped — nothing to publish" >&2
  exit 1
fi

npm run build

# --- publish: a private mktemp userconfig stands fail-closed, then the loop --
if ! workdir=$(mktemp -d "${TMPDIR:-/tmp}/docblocks-npmrc.XXXXXX"); then
  echo "publish: cannot create the private userconfig directory — refusing to publish" >&2
  exit 1
fi
# The trap deletes only this run's mktemp directory — never a preexisting path.
trap 'rm -rf -- "$workdir" 2>/dev/null || true' EXIT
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
printf '%s\n' "$pending_changesets" | while IFS= read -r cs; do
  if [ -n "$cs" ] && [ ! -e "$cs" ]; then add "$cs"; fi
done
unexpected=$(git diff --cached --name-only | grep -vxFf "$workdir/staged" || true)
if [ -n "$unexpected" ]; then
  # Unstage only this run's exact paths: an unexpected or concurrently staged
  # path survives the rollback untouched.
  while IFS= read -r p; do
    git reset -q -- "$p"
  done < "$workdir/staged"
  echo "publish: the staged diff carries unexpected paths — this run's paths were unstaged:" >&2
  printf '%s\n' "$unexpected" >&2
  echo "publish: commit the version bump manually" >&2
  exit 1
fi

versions=$(for p in $bumped; do node -p "require('./$p/package.json').version"; done)
joined=$(printf '%s\n' "$versions" | awk 'NR>1 { printf " and " } { printf "%s", $0 }')
git commit -m "chore(release): $joined"