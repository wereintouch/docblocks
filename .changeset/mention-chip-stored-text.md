---
"docblocks-react-ui": patch
---

The mention chip's stored text stays over an input near the chip. The chip's
display label (the consumer's `resolveLabel` live resolution over the target's
id) no longer feeds the text diff or the flat offset's mapping: the island
stands the run's text over a `data-mention-text` projection at render time,
the logical reads (the input-diff's text, the offset's mapping) count the chip
over it, and a selection endpoint the browser seats inside the island's label
reads back at the nearest stored boundary.
