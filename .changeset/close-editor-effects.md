---
"docblocks-react-ui": patch
---

Close the editor's effect lifetime: the awareness publish now removes its window focus listener on cleanup and drops an in-flight async publish (the cipher's encrypt) on the unmount or a sync provider swap instead of writing over the stale provider; the slash Database picker stands a gated wrapper ahead of its hooks, so the database bridge can drop while the picker is open without a hook-order violation.
