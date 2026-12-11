import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, sep } from "node:path";

const DECLARATIONS = [
  "docblocks-core/dist/index.d.mts",
  "docblocks-react-ui/dist/index.d.mts",
  "docblocks-react-ui/dist/mermaid/index.d.mts",
  "docblocks-react-ui/dist/pdf/index.d.mts",
];

function checkConsumerTypes(consumerDir, resolution, module) {
  const root = realpathSync(consumerDir);
  const tsc = realpathSync(join(root, "node_modules/typescript/bin/tsc"));
  assert(tsc.startsWith(`${root}${sep}`), `TypeScript was not installed in the consumer: ${tsc}`);
  const { status, error, stdout, stderr } = spawnSync(
    process.execPath,
    [
      "--no-global-search-paths",
      tsc,
      "--module",
      module,
      "--moduleResolution",
      resolution,
      "--listFiles",
      "--pretty",
      "false",
    ],
    { cwd: root, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } }
  );
  if (error) throw error;
  if (status !== 0) {
    // Keep diagnostics, but omit the file list from failed compilations.
    const diagnostics = stdout.split(/\r?\n/).filter((line) => !isAbsolute(line));
    throw new Error(`${resolution} consumer typecheck failed (${status}):\n${diagnostics.join("\n")}${stderr}`);
  }
  const files = new Set(
    stdout
      .trim()
      .split(/\r?\n/)
      .map((file) => realpathSync(file))
  );
  for (const file of files) {
    assert(file.startsWith(`${root}${sep}`), `${resolution} loaded a file outside the consumer: ${file}`);
  }
  for (const declaration of DECLARATIONS) {
    assert(files.has(join(root, "node_modules", declaration)), `${resolution} did not load ${declaration}`);
  }
}

function verifyConsumerTypes(consumerDir) {
  const fixtures = ["consumer-types.tsx", "dbx-consumer-types.ts"];
  for (const fixture of fixtures) {
    copyFileSync(new URL(`./fixtures/${fixture}`, import.meta.url), join(consumerDir, fixture));
  }
  writeFileSync(
    join(consumerDir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        target: "ES2022",
        jsx: "react-jsx",
        types: [],
        strict: true,
        verbatimModuleSyntax: true,
        skipLibCheck: false,
        noEmit: true,
      },
      files: fixtures,
    })
  );
  for (const [resolution, module] of [
    ["bundler", "ESNext"],
    ["nodenext", "NodeNext"],
  ]) {
    checkConsumerTypes(consumerDir, resolution, module);
  }
}

export { verifyConsumerTypes };
