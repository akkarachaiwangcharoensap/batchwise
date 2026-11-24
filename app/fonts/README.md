# UI icon font

`bootstrap-ui.woff2` is a 26-icon, 2,592-byte subset of
[Bootstrap Icons 1.13.1](https://github.com/twbs/icons/tree/v1.13.1), used under
the included MIT license. Only the WOFF2 subset is delivered to browsers.
`next/font/local` self-hosts and preloads it; no CDN, Bootstrap CSS/JS, runtime
dependency or network access is needed to build or render the app.

The upstream font is
`https://raw.githubusercontent.com/twbs/icons/v1.13.1/font/fonts/bootstrap-icons.woff2`.
The upstream SHA-256 is
`6c75710364a1ca5604267716f6d28997b26319fdb078cf11e0b42ab66ff2ea61`.
The semantic names and upstream codepoints live in
[`components/ui/icon-glyphs.json`](../../components/ui/icon-glyphs.json). To change the set, consult the matching upstream
`font/bootstrap-icons.json`, update the manifest, then regenerate:

```sh
python scripts/subset-icons.py /path/to/bootstrap-icons.woff2
```

This optional maintainer command requires `fonttools[woff]`; it is not part of
the application dependencies or build. Retain `LICENSE-bootstrap-icons.txt`.
Keep icons decorative through `Icon`; buttons and links must retain visible
text or an accessible label. The logo and chart graphics remain SVG.
