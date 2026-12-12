---
"docblocks-react-ui": minor
---

Add read-only computed columns and a formula editor for bridges that support `formulaV1`. The editor preserves typed literals and field references, requires a successful preview of the current expression, and warns before a result type change removes obsolete conditions for that column from the current view. Use `formula_error` to find cells with errors separately from empty cells.

The `docblocks-react-ui/formula` subpath provides the `registry-1` descriptors, validator and reference evaluator for tests. The DBX/1 fixtures now include X09 (`candidate.4`).
