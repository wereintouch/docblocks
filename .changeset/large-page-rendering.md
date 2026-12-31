---
"docblocks-react-ui": patch
---

Speed up document loading by avoiding forced layout between initial text writes and batching snapshot updates. Large pages keep text and navigation anchors available while loading drag controls near the viewport. Canvas panning reuses committed item and connector bounds.
