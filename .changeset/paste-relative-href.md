---
"docblocks-react-ui": patch
---

The rich `text/html` paste's link whitelist stands the core's public link's
contract (`isSafeLinkHref`): the scheme-less (relative) path and the
protocol-relative URL keep the `link` mark over the paste (the relative's
`href` no longer drops silently — the text without the mark), and the
`mailto:` / the `tel:` stands the mark over the parity with the markdown
paste's and the link editor's stands. The other scheme (the `javascript:`'s
/ the `data:`'s stand) keeps the degrade over the text without the mark.
