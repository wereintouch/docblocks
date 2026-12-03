---
"docblocks-react-ui": minor
---

The `in` / `not in` filter over enum and row-link columns uses the ref
picker instead of the comma-separated raw-id input: the trigger stands the
selected labels (a skeleton while the reference data loads), the popover the
shared option list's checkboxes, and the wire value stays the id array. The
plain types keep the comma list. The operators are reachable over the
consumer's `operators` override (the package's default ref catalog keeps
`is` / `is not` / the emptiness checks).
