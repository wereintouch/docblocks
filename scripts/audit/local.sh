#!/usr/bin/env bash
# Audit trusted committed sources in a fresh loopback-only network namespace.
set -euo pipefail
umask 077
root=$(git rev-parse --show-toplevel)
cd "$root"
sha=$(git rev-parse --verify --end-of-options "${AUDIT_REV:-HEAD}^{commit}")
mkdir -p .tmp/audit-local
result=$(mktemp -d "$root/.tmp/audit-local/run-XXXXXXXX")
work="$result/work"
mkdir -p "$work/src" "$work/home/.npm" "$work/tmp"
trap 'rm -rf -- "$work"' EXIT
export AUDIT_SHA="$sha" AUDIT_RESULT_DIR="$result"
printf 'Audit %s\nResults: %s\n' "$sha" "$result"

blocked() {
  printf '%s\n' "$1" | tee -a "$result/setup.log" >&2
  node "$root/scripts/audit/run.mjs" --blocked "$1"
  exit 1
}

# Only the requested revision and local dependency caches enter the run.
# User npm configuration, credentials and checkout changes are not copied.
cache=${AUDIT_NPM_CACHE:-${npm_config_cache:-$HOME/.npm}}
browsers=${PLAYWRIGHT_BROWSERS_PATH:-${XDG_CACHE_HOME:-$HOME/.cache}/ms-playwright}
[[ -d "$cache/_cacache" ]] || blocked 'Missing offline npm content cache (AUDIT_NPM_CACHE).'
[[ -d "$browsers" ]] || blocked 'Missing Playwright browser cache (PLAYWRIGHT_BROWSERS_PATH).'
for tool in unshare ip cp tar; do command -v "$tool" >/dev/null || blocked "Missing prerequisite: $tool"; done
host_net=$(readlink /proc/self/ns/net) || blocked 'Linux network namespaces are required.'
node_bin=$(dirname "$(node -p 'process.execPath')")
clean_path="$node_bin:/usr/local/bin:/usr/bin:/bin"
if ! git archive "$sha" | tar -x -C "$work/src"; then blocked 'Cannot export the requested revision.'; fi
[[ -f "$work/src/scripts/audit/run.mjs" ]] || blocked 'The requested revision has no local audit runner.'

# The parent maps to root only inside the new user namespace. Killing the
# namespace init also reaps test servers if a runner times out or is interrupted.
status=0
env -i PATH="$clean_path" HOME="$work/home" TMPDIR="$work/tmp" LANG=C.UTF-8 CI=1 \
  AUDIT_SHA="$sha" AUDIT_RESULT_DIR="$result" AUDIT_HOST_NET="$host_net" \
  PLAYWRIGHT_BROWSERS_PATH="$(realpath "$browsers")" npm_config_offline=true \
  npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false \
  npm_config_userconfig="$work/home/.npmrc" npm_config_globalconfig="$work/home/global.npmrc" \
  unshare --user --map-root-user --net --pid --fork --kill-child bash -eu -o pipefail -c '
    ip link set lo up
    [[ $(readlink /proc/self/ns/net) != "$AUDIT_HOST_NET" ]]
    printf "Network: private loopback; HTTP 40190, WebSocket 40191; no host ports.\n"
    cp -R --reflink=auto -- "$1/_cacache" "$HOME/.npm/"
    cd "$2/src"
    node --version
    npm --version
    npm ci --offline --no-audit --no-fund
    npm run build
    node scripts/audit/run.mjs
  ' audit "$(realpath "$cache")" "$work" >"$result/setup.log" 2>&1 || status=$?
if [[ ! -s "$result/report.json" || ! -s "$result/report.md" ]]; then
  tail -n 12 "$result/setup.log" >&2
  blocked "Isolation, offline setup or audit execution did not complete (exit $status); see setup.log."
fi
printf 'Report: %s/report.md\n' "$result"
exit "$status"
