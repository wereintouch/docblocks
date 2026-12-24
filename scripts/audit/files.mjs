const ui = (name, expected, ...cases) => ({ path: `packages/react-ui/test/${name}`, expected, cases });
const browser = (name, expected, ...cases) => ({ path: `test/e2e/${name}.spec.ts`, expected, cases });
const packaging = (expected, ...cases) => ({ path: "test/packaging/packaging.test.mjs", expected, cases });

export { browser, packaging, ui };
