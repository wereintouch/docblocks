---
"docblocks-react-ui": patch
---

Switching a mounted editor from the read-only (view / published) mode to
the edit mode — without a remount or a reload — re-arms the page's
per-block input handlers: a document opened in read mode (or switched to
read mode and reloaded) commits typed text and splits on Enter after the
switch, instead of leaving the browser's native phantom lines and throwing
an invalid-selection error over the diverged DOM.
