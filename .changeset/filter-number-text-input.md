---
"docblocks-react-ui": patch
---

The filter's number value input stands a text field over `inputmode="decimal"`
(the cell's number input's parity): the minus stands only where the value
stays a valid number (a mid-value minus never enters — the condition's value
stands instead of the field blanking over the restore), and a partial draft
(the lone minus, the trailing dot) holds over the propagated value until it
stands a finite number.
