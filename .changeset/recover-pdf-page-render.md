---
"docblocks-react-ui": patch
---

Recover the PDF preview from a page read's or render's failure: the preview falls back to the native viewer of the current file with the failing page's number instead of keeping the stale page's bitmap, a superseded render or a url switch drops its late failure, and the fullscreen zoom's page reads no longer reject unhandled.
