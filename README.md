# material · GitHub Pages

A static introduction to material, published from this branch's root at
https://floor.github.io/material/. The documentation's canonical home remains
https://md3.io/.

## Build and preview

Requires Bun. The served output is committed: `index.html` and `assets/`.

```sh
bun install --frozen-lockfile
bun run build
bun test test/site.test.js
bun run serve
```

Open http://localhost:4173/material/. The preview deliberately serves the
`/material/` base path, including every linked declarative-shadow stylesheet.
No runtime server, CDN, API, or framework is needed for publication.

The nine cards use material's web components. Their native title links cover the
text region; live demos remain independently usable. Links and server-rendered
component visuals are present before JavaScript loads. Light/dark follows the
system preference. Keyboard users have a skip link and native links; the demos
keep the components' own keyboard behavior.

## Package provenance

Pinned package: **material 3.19.0**, from https://registry.npmjs.org/material/3.19.0.
The npm tarball's verified integrity is:

```
sha512-DDH1ehUw5UJ3Dib7QY7l5PAJJBaUkOjVJMO7CN2R9vFPdb9OUrHbtyq9U1201ixR7OtxyQLE5J2a19KgIQgylA==
```

`bun.lock` pins the same integrity. `assets/site.js` bundles only the selected
component definitions and registered shadow styles. `assets/material/` contains
the styles referenced by the rendered page, the base styles, the hero button
styles, and the package's unmodified MIT `LICENSE`. No full package copy is
served. The gem comes from md3.io's `public/favicon.svg`; the three small abstract
carousel landscapes are original SVGs. Card names and summaries are from
md3.io's catalog.

## Verification

```sh
bun run test:browser
```

The browser check exercises 390px/1280px in light/dark at `/material/`, verifies
all nine upgraded demos and native destinations, checks overflow and browser
errors, uses button-group selection and both pickers, and checks keyboard entry.
It writes four full-page captures to ignored `captures/`. Set `CAPTURE_EXPORT=1`
to print the captures as base64 for collecting temporary review evidence.

This change must remain a draft until the preview has been reviewed. Merging
into `gh-pages` publishes the committed output.
