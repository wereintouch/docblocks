#!/usr/bin/env node
// The packaging gate: verifies the published tarball composition and that a
// clean project uses the runtime entries, CSS, and strict TypeScript declarations
// without relying on the monorepo. Run `npm run build` first.
// For an offline audit, run this script directly with DOCBLOCKS_AUDIT_OFFLINE=1
// and a scratch HOME with a populated .npm cache.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { verifyConsumerTypes } from "./consumer-types.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(here, "..", "..");
const DBX_FILES = [
  "X01.json",
  "X02.json",
  "X03.json",
  "X04.json",
  "X05.json",
  "X06.json",
  "X07.json",
  "X08.json",
  "X09.json",
  "manifest.json",
].map((file) => `conformance/dbx-v1/${file}`);

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    failures += 1;
    console.error(`  ✗ ${msg}`);
  } else {
    console.log(`  ✓ ${msg}`);
  }
}
function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
}

function auditNpmEnv(env, userconfig, globalconfig) {
  const home = realpathSync(homedir());
  if (home === realpathSync(userInfo().homedir)) throw new Error("An offline audit requires a scratch HOME");
  const cache = join(home, ".npm");
  mkdirSync(cache, { recursive: true });
  if (realpathSync(cache) !== cache) throw new Error("The offline npm cache must be inside the scratch HOME");
  return {
    ...env,
    HOME: home,
    npm_config_cache: cache,
    npm_config_offline: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_update_notifier: "false",
    npm_config_userconfig: userconfig,
    npm_config_globalconfig: globalconfig,
  };
}

const tmp = mkdtempSync(join(tmpdir(), "docblocks-pack-"));
try {
  const offline = process.env.DOCBLOCKS_AUDIT_OFFLINE === "1";
  // Ignore user lifecycle policies during install. Audit settings must also
  // reach the npm commands invoked by prepack.
  const userconfig = join(tmp, "userconfig");
  writeFileSync(userconfig, "");
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)));
  const npmEnv = offline ? auditNpmEnv(cleanEnv, userconfig, join(tmp, "globalconfig")) : cleanEnv;

  // --- Pack both packages into a scratch dir -------------------------------
  console.log("packing the published tarballs …");
  for (const workspace of ["docblocks-core", "docblocks-react-ui"]) {
    sh("npm", ["pack", `--workspace=${workspace}`, `--pack-destination=${tmp}`], offline ? { env: npmEnv } : {});
  }
  const tarballs = readdirSync(tmp).filter((f) => f.endsWith(".tgz"));
  const coreTgz = tarballs.find((f) => f.startsWith("docblocks-core-"));
  const uiTgz = tarballs.find((f) => f.startsWith("docblocks-react-ui-"));
  assert(!!coreTgz, "the core tarball packs");
  assert(!!uiTgz, "the react-ui tarball packs");
  if (!coreTgz || !uiTgz) process.exit(1);

  const list = (tgz) =>
    sh("tar", ["-tzf", join(tmp, tgz)])
      .split("\n")
      .filter(Boolean)
      .map((l) => l.replace(/^package\//, ""));

  // --- Composition: the required documents + files are in the archives -----
  // The allowlist stands the exact composition (not a prefix stand): a new
  // artifact (a font, a worker file, a chunk) must land in the list
  // consciously — the prefix stand would let an unexpected file ship
  // unreviewed.
  console.log("checking the tarball composition …");
  const coreFiles = list(coreTgz);
  for (const f of ["package.json", "README.md", "CHANGELOG.md", "LICENSE", "dist/index.mjs", "dist/index.d.mts"]) {
    assert(coreFiles.includes(f), `the core archive carries ${f}`);
  }
  const coreAllowed = (f) =>
    f === "package.json" ||
    f === "README.md" ||
    f === "CHANGELOG.md" ||
    f === "LICENSE" ||
    f === "dist/index.mjs" ||
    f === "dist/index.d.mts";
  assert(coreFiles.every(coreAllowed), "the core archive carries no files outside the exact allowlist");

  const uiFiles = list(uiTgz);
  for (const f of [
    "package.json",
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
    "dist/index.mjs",
    "dist/index.d.mts",
    "dist/styles.css",
    "DATABASE-EXTENSIONS.md",
    "theme.css",
    "dist/fonts/OFL.txt",
    "dist/pdf/index.mjs",
    "dist/pdf/index.d.mts",
    "dist/mermaid/index.mjs",
    "dist/mermaid/index.d.mts",
    "dist/formula/index.mjs",
    "dist/formula/index.d.mts",
    ...DBX_FILES,
  ]) {
    assert(uiFiles.includes(f), `the react-ui archive carries ${f}`);
  }
  assert(
    uiFiles.filter((f) => f.startsWith("dist/fonts/") && f.endsWith(".woff2")).length > 0,
    "the react-ui archive carries the self-hosted fonts (dist/fonts/*.woff2)"
  );
  const uiSubpathModules = [
    "dist/pdf/index.mjs",
    "dist/pdf/index.d.mts",
    "dist/mermaid/index.mjs",
    "dist/mermaid/index.d.mts",
    "dist/formula/index.mjs",
    "dist/formula/index.d.mts",
  ];
  // The dist's root level stands the entry + the build's hashed chunks
  // (the code-split .mjs / the d.ts chunks — the names are content-hashed,
  // so the pattern is the level + the extension); the subpath directories
  // stand the exact lists (a new file in them must land in the list
  // consciously).
  const uiAllowed = (f) =>
    f === "package.json" ||
    f === "README.md" ||
    f === "CHANGELOG.md" ||
    f === "LICENSE" ||
    f === "DATABASE-EXTENSIONS.md" ||
    f === "theme.css" ||
    f === "dist/styles.css" ||
    f === "dist/fonts/OFL.txt" ||
    (f.startsWith("dist/fonts/") && f.endsWith(".woff2")) ||
    (f.startsWith("dist/") && !f.slice("dist/".length).includes("/") && (f.endsWith(".mjs") || f.endsWith(".d.mts"))) ||
    uiSubpathModules.includes(f) ||
    DBX_FILES.includes(f);
  assert(uiFiles.every(uiAllowed), "the react-ui archive carries no files outside the exact allowlist");
  assert(
    !uiFiles.some((f) => f.startsWith("dist/.tmp/")),
    "the react-ui archive carries no build intermediates (dist/.tmp)"
  );

  // --- Clean consumer: a fresh project installs both and uses them ---------
  console.log("installing both tarballs into a clean project …");
  const consumerDir = join(tmp, "consumer");
  mkdirSync(consumerDir, { recursive: true });
  const { packages } = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
  const locked = (names) => Object.fromEntries(names.map((name) => [name, packages[`node_modules/${name}`].version]));
  const peers = {
    react: "^19.0.0",
    "react-dom": "^19.0.0",
    "framer-motion": "^12.0.0",
    mermaid: "^12.0.0",
    "pdfjs-dist": "^6.0.0",
  };
  writeFileSync(
    join(consumerDir, "package.json"),
    JSON.stringify(
      {
        name: "docblocks-pack-consumer",
        private: true,
        version: "0.0.0",
        type: "module",
        dependencies: {
          "docblocks-core": `file:${join(tmp, coreTgz)}`,
          "docblocks-react-ui": `file:${join(tmp, uiTgz)}`,
          // Audit peer versions match the workspace lockfile used to seed the cache.
          ...(offline ? locked(Object.keys(peers)) : peers),
        },
        devDependencies: locked(["typescript", "@types/react", "@types/react-dom"]),
      },
      null,
      2
    )
  );
  sh(
    "npm",
    [
      "install",
      `--userconfig=${userconfig}`,
      "--workspaces=false",
      "--include=dev",
      "--ignore-scripts",
      offline ? "--offline" : "--prefer-offline",
      "--no-audit",
      "--no-fund",
      "--loglevel=error",
    ],
    { cwd: consumerDir, env: npmEnv }
  );

  // The minimal consumer: exercise the core entry, import the react-ui
  // entry + the subpath modules (the required peers' wiring — the full module
  // evaluation: a parse error stands the gate red, not only the resolution),
  // resolve the CSS (node cannot import it), and prove everything stands
  // inside the installed copy (not the monorepo).
  writeFileSync(
    join(consumerDir, "consume.mjs"),
    `import { readFileSync } from "node:fs";
import { createDoc } from "docblocks-core";

const doc = createDoc({ id: "consumer-doc" });
const para = doc.insertBlock("paragraph");
doc.insertText(para, 0, "hello from the consumer");
const json = doc.toJSON();
if (json.blocks[para]?.content?.[0]?.text !== "hello from the consumer")
  throw new Error("the core entry did not round-trip");

// The subpath imports stand the module evaluation (a parse error / a
// missing peer stands the gate red); the CSS stands the resolve + the read
// (node cannot import the css module).
const entry = await import("docblocks-react-ui");
const mermaid = await import("docblocks-react-ui/mermaid");
const pdf = await import("docblocks-react-ui/pdf");
if (typeof entry.Editor !== "function") throw new Error("the base entry did not export the Editor");
if (typeof entry.DocblocksI18nProvider !== "function")
  throw new Error("the base entry did not export the DocblocksI18nProvider");
if (typeof mermaid.MermaidCodeRenderer !== "function")
  throw new Error("the mermaid subpath did not export the renderer");
if (typeof pdf.PdfFirstPage !== "function") throw new Error("the pdf subpath did not export the preview");

const mermaidUrl = import.meta.resolve("docblocks-react-ui/mermaid");
const pdfUrl = import.meta.resolve("docblocks-react-ui/pdf");
const css = import.meta.resolve("docblocks-react-ui/styles.css");
const theme = import.meta.resolve("docblocks-react-ui/theme.css");

for (const url of [mermaidUrl, pdfUrl, css, theme]) {
  if (!url.includes("node_modules/docblocks-react-ui"))
    throw new Error(\`resolved outside the installed react-ui package: \${url}\`);
}
const cssText = readFileSync(new URL(css), "utf8");
if (cssText.length < 1000) throw new Error("styles.css is missing or empty");

for (const file of ${JSON.stringify(DBX_FILES)}) {
  const specifier = "docblocks-react-ui/" + file;
  const url = import.meta.resolve(specifier);
  if (!url.endsWith("/node_modules/" + specifier))
    throw new Error(\`resolved outside the expected installed conformance path: \${url}\`);
  await import(specifier, { with: { type: "json" } });
}

console.log("CONSUMER_OK");
`
  );
  const consumerOut = sh("node", ["consume.mjs"], { cwd: consumerDir });
  assert(
    consumerOut.includes("CONSUMER_OK"),
    "the clean consumer loads the entries, conformance JSON, and CSS from the installed packages"
  );
  verifyConsumerTypes(consumerDir);
  console.log("  ✓ strict bundler and nodenext consumers check declarations from their own install");
} catch (err) {
  failures += 1;
  console.error(`  ✗ ${err.message}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} packaging check(s) failed` : "\npackaging: all checks passed");
process.exit(failures ? 1 : 0);
