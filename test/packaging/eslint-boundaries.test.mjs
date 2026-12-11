import { ESLint } from "eslint";
import assert from "node:assert/strict";

const eslint = new ESLint();
const uiFile = "packages/react-ui/src/boundary-fixture.ts";
const coreFile = "packages/core/src/boundary-fixture.ts";

async function boundaryMessages(source, filePath = uiFile) {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(
    (message) =>
      message.ruleId === "docblocks/no-cross-boundary-import" ||
      message.ruleId === "@typescript-eslint/no-restricted-imports"
  );
}

for (const specifier of [
  "yjs",
  "yjs/dist/internal",
  "y-protocols",
  "y-protocols/awareness",
  "lib0",
  "lib0/encoding",
  "docblocks-core/internal",
  "@docblocks-core",
  "@docblocks-core/schema",
]) {
  for (const source of [`import "${specifier}";`, `import("${specifier}");`, `import(\`${specifier}\`);`]) {
    assert.ok((await boundaryMessages(source)).length > 0, `Expected rejection: ${source}`);
  }
}

for (const source of [
  'import("docblocks-core");',
  'import("docblocks-core-extra/internal");',
  'import("yjs-extra");',
  'import("./local");',
  "import(name);",
  "import(`yjs/${name}`);",
]) {
  assert.deepEqual(await boundaryMessages(source), [], `Expected allowance: ${source}`);
}
assert.ok((await boundaryMessages('import("../../../core/src/index");')).length > 0);
assert.deepEqual(await boundaryMessages('import("yjs");', coreFile), []);
assert.ok((await boundaryMessages('import("yjs");', "packages/react-ui/test/boundary-fixture.ts")).length > 0);
assert.ok((await boundaryMessages('import("yjs");', "packages/react-ui/src/mermaid/boundary-fixture.ts")).length > 0);
for (const [filePath, allowed, forbidden] of [
  [uiFile, [], ["mermaid", "pdfjs-dist"]],
  ["packages/react-ui/src/mermaid/nested/fixture.ts", ["mermaid"], ["pdfjs-dist"]],
  ["packages/react-ui/src/pdf/nested/fixture.ts", ["pdfjs-dist"], ["mermaid"]],
  ["packages/react-ui/test/nested/fixture.ts", ["mermaid", "pdfjs-dist"], []],
  ["packages/react-ui/src/mermaid-extra/fixture.ts", [], ["mermaid", "pdfjs-dist"]],
]) {
  for (const [peers, rejected] of [
    [allowed, false],
    [forbidden, true],
  ]) {
    for (const peer of peers) {
      for (const specifier of [peer, `${peer}/internal`]) {
        for (const source of [`import "${specifier}";`, `import("${specifier}");`, `import(\`${specifier}\`);`]) {
          const messages = await boundaryMessages(source, filePath);
          assert.equal(messages.length > 0, rejected, `${filePath}: ${source}`);
        }
      }
    }
  }
}
assert.deepEqual(await boundaryMessages('import("mermaid-extra");'), []);
assert.deepEqual(await boundaryMessages('import("pdfjs-dist-extra");'), []);
assert.deepEqual(await boundaryMessages('import("mermaid");', coreFile), []);
console.log("ESLint import boundary regression tests passed");
