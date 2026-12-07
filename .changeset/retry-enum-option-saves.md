---
"docblocks-react-ui": patch
---

Bind the created enum option's row id to the column form's draft immediately over each create receipt, so a retry of a failed options save (e.g. a refused column rename) saves the created option instead of duplicating it; a second Save press while the commit is in flight stands a no-op.
