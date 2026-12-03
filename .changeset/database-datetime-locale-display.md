---
"docblocks-react-ui": patch
---

The date and the date-and-time cells render over the UI locale (`medium`
date, `short` time — the system columns' formatter) instead of the fixed
`dd.MM.yyyy` / `HH:mm[:ss]` mask. A value whose time is the midnight zero
keeps the date-only stand; the committed wire value and the paste gates are
unchanged.
