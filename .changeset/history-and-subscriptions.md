---
"docblocks-core": patch
---

Undo and redo now record the time of the operation in the same update as the content change. Empty text insertions validate marks, and failed initial WebSocket deliveries no longer leave a listener registered.
