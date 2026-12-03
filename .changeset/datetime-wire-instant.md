---
"docblocks-react-ui": patch
---

The datetime's cell / filter values commit as the UTC's instant (the
entered local calendar converted over the browser's timezone) instead of
the offsetless local wall-clock: the backend's tz-less read of a wall-clock
stood the shifted instant (the entered 11:00 stored and displayed as 14:00
over a UTC-backed store). The read path keeps the wire instants' instant
stand (the local-calendar display) and the legacy's offsetless stand; the
filter's `is` / `is not` compare the datetime's values over their instants
(the same instant over the different forms stands the match).
