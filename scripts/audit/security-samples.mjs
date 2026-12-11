import { browser, packaging, ui } from "./files.mjs";

const SECURITY_SAMPLES = [
  {
    id: "S1",
    name: "Published snapshot, live view, and pending selection grants",
    gap: "No production authorization, transport isolation, or assurance about consumer identity and cipher handling.",
    files: [
      browser(
        "published",
        "The simulated handoff shows published text with no viewer live doc; absent snapshot shows a placeholder; later live text stays absent.",
        "the viewer's pane stands the snapshot over the publish's handoff (the switcher's stand off)",
        "the viewer's pane stands the placeholder over the absent snapshot (the live's state stands no render)",
        "the published's snapshot stands static over the live's edits (the reader stands no live's state)"
      ),
      browser(
        "view-mode",
        "Typing after entry to live view leaves document JSON unchanged and does not show the formatting toolbar over the settle window.",
        "the view mode stands the page read-only (the caret's and the write's stands off)"
      ),
      ui(
        "presence-pending-grant.test.tsx",
        "A default-off frame has identity only; revocation and view entry clear sent selection and discard late ciphertext, with no document change callback or wire update. Local and remote document edits are positive controls.",
        "clears shared selection and drops pending encryption without document changes when revoking the grant",
        "clears shared selection and drops pending encryption without document changes when entering view mode"
      ),
    ],
  },
  {
    id: "S2",
    name: "Paste projection, iframe policy, and download URL gate",
    gap: "No exhaustive sanitizer, generated HTML export, Mermaid isolation, or consumer blob provenance review.",
    files: [
      ui(
        "html-paste-security.test.ts",
        "An inert HTML fixture projects only text, the allowed link, and hex color marks; event attributes are not copied into runs.",
        "stands the marks and the text only (no event handlers reach the runs)"
      ),
      ui(
        "embed.test.tsx",
        "The default iframe has an empty sandbox attribute; explicit policy can change or remove it. The test inspects DOM attributes, not browser isolation.",
        "stands the restrictive default sandbox over the iframe (the empty string: no scripts, opaque origin, no parent reach)",
        "applies the consumer's embedSandbox policy (the explicit trusted grant stands over the restrictive default)",
        "stands no sandbox when the policy returns null (a fully trusted embed)"
      ),
      ui(
        "download-href-gate.test.tsx",
        "A disallowed store URL yields a disabled control with no anchor; an allowed URL yields an anchor.",
        "the hostile store's download url stands the disabled control (the anchor's no-mount)",
        "the safe store's download url stands the anchor (the gate's stand)"
      ),
    ],
  },
  {
    id: "S3",
    name: "Built tarball manifest allowlists",
    gap: "Filenames are checked, not artifact contents for secrets, release credentials, provenance, or live npm permissions. No publish steps execute.",
    files: [
      packaging(
        "Both archives contain required entries and match the test's allowlist rules, including patterns for hashed UI chunks and fonts.",
        "the core tarball packs",
        "the react-ui tarball packs",
        "the core archive carries package.json",
        "the core archive carries README.md",
        "the core archive carries CHANGELOG.md",
        "the core archive carries LICENSE",
        "the core archive carries dist/index.mjs",
        "the core archive carries dist/index.d.mts",
        "the core archive carries no files outside the exact allowlist",
        "the react-ui archive carries package.json",
        "the react-ui archive carries README.md",
        "the react-ui archive carries CHANGELOG.md",
        "the react-ui archive carries LICENSE",
        "the react-ui archive carries dist/index.mjs",
        "the react-ui archive carries dist/index.d.mts",
        "the react-ui archive carries dist/styles.css",
        "the react-ui archive carries theme.css",
        "the react-ui archive carries dist/fonts/OFL.txt",
        "the react-ui archive carries dist/pdf/index.mjs",
        "the react-ui archive carries dist/pdf/index.d.mts",
        "the react-ui archive carries dist/mermaid/index.mjs",
        "the react-ui archive carries dist/mermaid/index.d.mts",
        "the react-ui archive carries the self-hosted fonts (dist/fonts/*.woff2)",
        "the react-ui archive carries no files outside the exact allowlist",
        "the react-ui archive carries no build intermediates (dist/.tmp)"
      ),
    ],
  },
];

export { SECURITY_SAMPLES };
