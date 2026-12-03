---
"docblocks-react-ui": patch
---

The column manager's drag release commits the reorder even when the live
preview has already reordered the list (the former no-op check stood over
the preview's draft — a settled preview discarded the write, so the list
snapped back to the committed order). The no-op check now stands over the
committed order.
