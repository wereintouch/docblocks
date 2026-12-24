import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fileDir = path.dirname(fileURLToPath(import.meta.url));

// The reference bridge's conformance suite: the harness tests its own
// in-memory bridge against the package's public contract (the bare
// `docblocks-react-ui` import resolves to the package's src, the same view
// the package's own unit tests stand — no dist build required). The
// `formula` subpath stands the reference evaluator's source entry (the
// exact stand — the alias's prefix match would bend it over the base
// entry's file path).
export default defineConfig({
  test: { environment: "node" },
  resolve: {
    alias: {
      "docblocks-react-ui/formula": path.resolve(fileDir, "../../packages/react-ui/src/formula/index.ts"),
      "docblocks-react-ui": path.resolve(fileDir, "../../packages/react-ui/src/index.ts"),
    },
  },
});
