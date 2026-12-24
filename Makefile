# Local task runner for the docblocks monorepo.
# Targets wrap the npm scripts (see package.json); `make help` lists them all.
#
# `make publish` runs `scripts/release-publish.sh`: the version bump + the
# build + the npm publish over the bumped packages + the release commit.
# The environment's NPM_TOKEN takes precedence over `.env`. The token is
# written to a private temporary npm config and removed on exit. The release
# commit stages individual release files. `make release-check` exercises
# the recipe locally without publishing.

.DEFAULT_GOAL := help

CORE := -w packages/core
UI := -w packages/react-ui
PG := -w apps/playground
B ?= chromium
SHARDS ?= 4
WORKERS ?= 2

.PHONY: help lint lint-fix format format-check typecheck typecheck-core typecheck-ui typecheck-playground deprecations changesets build build-core test test-core test-ui unit unit-f e2e e2e-shard e2e-ff e2e-webkit e2e-all e2e-file dev-gate audit-local check full version release-check publish dev clean

help: ## Show this help (default target)
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2}'

## Quality gates

lint: ## ESLint, whole repo (includes the boundary gates)
	npm run lint

lint-fix: ## ESLint with autofix
	npm run lint:fix

format: ## Prettier: write formatting for all files
	npm run format

format-check: ## Prettier: check only (fails on unformatted files)
	npm run format:check

typecheck: ## tsc --noEmit in every workspace (core, react-ui, playground)
	npm run typecheck

typecheck-core: ## tsc --noEmit: docblocks-core
	npm run typecheck $(CORE)

typecheck-ui: ## tsc --noEmit: docblocks-react-ui (resolves core from dist: run `make build` first on a fresh clone)
	npm run typecheck $(UI)

typecheck-playground: ## tsc --noEmit: playground app
	npm run typecheck $(PG)

deprecations: ## Deprecated API usage over the typecheck's tsconfigs (fails; inline deprecation-allow markers)
	npm run check:deprecations

changesets: ## Pending changesets' frontmatter parses (the real changesets parser; a broken fence fails here, not at publish)
	npm run check:changesets

## Build and tests

build: ## Build dist for both packages (core first)
	npm run build

build-core: ## Build dist for docblocks-core
	npm run build $(CORE)

test: ## Unit tests (vitest, all workspaces; sibling packages resolve from dist)
	npm test

test-core: ## Unit tests: docblocks-core
	npm test $(CORE)

test-ui: ## Unit tests: docblocks-react-ui
	npm test $(UI)

unit: ## All unit tests (vitest, ~10s wall) — the e2e stands separate (make e2e / e2e-file)
	npm test

e2e: ## Playwright E2E over the chromium project (playground consumes react-ui from dist — make build first)
	PLAYWRIGHT_RETRIES=1 npm run test:e2e

e2e-shard: ## E2E sharded across N dev servers (SHARDS=4 WORKERS=2 — the loaded-machine's clean stand, ~55% faster)
	SHARDS=$(SHARDS) WORKERS=$(WORKERS) node scripts/e2e-shard.mjs

e2e-ff: ## Playwright E2E over the firefox project
	PLAYWRIGHT_RETRIES=1 npm run test:e2e:firefox

e2e-webkit: ## Playwright E2E over the webkit project (the closest-to-Safari engine)
	PLAYWRIGHT_RETRIES=1 npm run test:e2e:webkit

e2e-all: ## Playwright E2E over every browser project (chromium + firefox + webkit)
	PLAYWRIGHT_RETRIES=1 npm run test:e2e:all

e2e-file: ## E2E a single spec (make e2e-file F=test/e2e/canvas-connectors.spec.ts; B=chromium|firefox|webkit, default chromium)
	@test -n "$(F)" || { echo "usage: make e2e-file F=<spec path> [B=chromium|firefox|webkit]"; exit 1; }
	case "$(B)" in \
		chromium) PLAYWRIGHT_RETRIES=1 npm run test:e2e -- $(F);; \
		firefox) PLAYWRIGHT_RETRIES=1 npm run test:e2e:firefox -- $(F);; \
		webkit) PLAYWRIGHT_RETRIES=1 npm run test:e2e:webkit -- $(F);; \
		*) echo "B must be chromium, firefox or webkit"; exit 1;; \
	esac

unit-f: ## Unit tests: a single file (make unit-f F=packages/react-ui/test/canvas.test.tsx; F=apps/playground/test/database-bridge.test.ts)
	@test -n "$(F)" || { echo "usage: make unit-f F=<test file>"; exit 1; }
	case "$(F)" in \
		packages/core/*) npm test -w packages/core -- "$(patsubst packages/core/%,%,$(F))";; \
		packages/react-ui/*) npm test -w packages/react-ui -- "$(patsubst packages/react-ui/%,%,$(F))";; \
		apps/playground/*) npm test -w apps/playground -- "$(patsubst apps/playground/%,%,$(F))";; \
		*) echo "F must be under packages/core, packages/react-ui or apps/playground"; exit 1;; \
	esac

dev-gate: ## Daily dev loop (~20s): lint + typecheck + unit tests
	npm run lint && npm run typecheck && npm test

## Gates

audit-local: ## Run the offline contract samples at HEAD (or AUDIT_REV) in an isolated Linux network
	bash scripts/audit/local.sh

check: lint typecheck deprecations changesets release-check ## Quick gate: lint + typecheck + deprecations + changesets + the release-recipe stub check

full: ## Full local gate: lint -> format -> build -> typecheck -> deprecations -> changesets -> test -> packaging -> e2e
	PLAYWRIGHT_RETRIES=1 npm run check

## Release

version: ## The changeset's version (the packages' bumps over the pending changesets)
	npx changeset version

release-check: ## The publish recipe's stub regression (stubbed git/npm/npx in a disposable fixture — no publish, no network)
	node test/packaging/release-recipe.test.mjs

publish: ## The npm's publish (the version's bump + the build + the npm's publish over the bumped packages + the bump's commit; scripts/release-publish.sh stands the recipe, the NPM_TOKEN env wins over the .env)
	@sh scripts/release-publish.sh

## Dev and cleanup

dev: ## Playground dev server (Vite; consumes react-ui from dist — make build first)
	npm run dev $(PG)

clean: ## Remove build artifacts (dist, test reports)
	rm -rf packages/core/dist packages/react-ui/dist test-results playwright-report
