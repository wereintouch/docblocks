---
"docblocks-core": patch
---

Raise the default incoming WebSocket message limit to 16 MiB. Reject oversized messages without applying them and close the connection before notifying the optional `onFrameTooLarge` callback. The optional `onInitialSync` callback distinguishes the first applied sync step2 on each connection from socket open and incremental updates. The wire format and offline buffer limit are unchanged.
