---
"docblocks-react-ui": minor
---

The embed iframe's default sandbox is now the maximally restrictive one (the empty string: no scripts, opaque origin, no parent reach) instead of the interactive `allow-scripts allow-same-origin allow-forms allow-popups` grant. Embedded content stands untrusted by default; an interactive or same-origin embed is an explicit opt-in via the `embedSandbox` policy (e.g. `allow-scripts allow-same-origin`), and `null` still stands no sandbox (a fully trusted embed). Consumers relying on the previous interactive default must supply it through `embedSandbox`.
