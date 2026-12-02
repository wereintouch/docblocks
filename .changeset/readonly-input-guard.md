---
"docblocks-react-ui": patch
---

The read-only mode (view / published) stands no write over the engine's
residual event delivery: the block's keydown gestures and the DOM input's
commit are gated over the mode, and the edit mode's entry re-syncs the
text DOM from the store's runs (the read mode's residual DOM stand — the
engine's leftover session over the non-editable inner — is discarded
instead of feeding the first edit's commit).
