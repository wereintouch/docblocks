---
"docblocks-react-ui": patch
---

The datetime cell reads the backend's wire instants (the ISO 8601 `Z` /
`±HH:MM` offset and the fractional seconds) instead of rendering them empty,
and the paste / filter validation admits only the ISO shapes — the locale
forms are skipped rather than rejected by the backend with a 422.
