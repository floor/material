# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 13c2f59f6 on 2026-12-04. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.3 KB | 3.7 KB | — |  |
| badge | 17.1 KB | 6.0 KB | +2.2 KB |  |
| bottom-app-bar | 12.9 KB | 4.9 KB | +1.1 KB |  |
| bottom-sheet | 23.5 KB | 8.9 KB | +5.1 KB |  |
| side-sheet | 19.8 KB | 7.4 KB | +3.7 KB |  |
| button | 23.3 KB | 8.5 KB | +4.8 KB | +7.7 KB |
| button-group | 41.6 KB | 14.4 KB | +10.6 KB | +7.7 KB |
| card | 23.3 KB | 8.1 KB | +4.3 KB | +10.6 KB |
| carousel | 48.0 KB | 18.7 KB | +15.0 KB |  |
| checkbox | 18.4 KB | 6.5 KB | +2.8 KB |  |
| chips | 30.2 KB | 10.1 KB | +6.3 KB |  |
| datepicker | 43.2 KB | 15.2 KB | +11.5 KB |  |
| dialog | 39.2 KB | 13.4 KB | +9.6 KB | +7.7 KB |
| divider | 11.4 KB | 4.5 KB | +0.7 KB |  |
| drawer | 31.7 KB | 11.5 KB | +7.8 KB |  |
| fab | 17.5 KB | 6.4 KB | +2.6 KB |  |
| fab-menu | 31.4 KB | 11.4 KB | +7.7 KB | +12.4 KB |
| extended-fab | 20.1 KB | 7.1 KB | +3.4 KB |  |
| icon-button | 21.1 KB | 7.3 KB | +3.6 KB |  |
| list | 22.6 KB | 8.1 KB | +4.4 KB |  |
| menu | 45.8 KB | 15.5 KB | +11.7 KB | +2.4 KB |
| navigation-bar | 17.9 KB | 6.7 KB | +3.0 KB |  |
| navigation-rail | 20.4 KB | 7.6 KB | +3.8 KB |  |
| progress | 32.7 KB | 12.1 KB | +8.4 KB |  |
| loading-indicator | 25.1 KB | 10.2 KB | +6.5 KB |  |
| split-button | 29.8 KB | 10.9 KB | +7.2 KB | +19.7 KB |
| radios | 16.8 KB | 5.9 KB | +2.2 KB |  |
| search | 35.2 KB | 12.0 KB | +8.3 KB |  |
| select | 44.2 KB | 14.5 KB | +10.8 KB | +13.1 KB |
| slider | 37.6 KB | 13.2 KB | +9.5 KB |  |
| snackbar | 38.3 KB | 13.5 KB | +9.8 KB | +7.7 KB |
| switch | 20.9 KB | 7.1 KB | +3.3 KB |  |
| tabs | 43.2 KB | 14.5 KB | +10.8 KB | +7.7 KB |
| text-field | 30.3 KB | 9.7 KB | +6.0 KB |  |
| timepicker | 47.5 KB | 16.9 KB | +13.1 KB |  |
| top-app-bar | 14.8 KB | 5.5 KB | +1.8 KB |  |
| tooltip | 20.8 KB | 7.5 KB | +3.8 KB |  |
| toolbar | 34.8 KB | 12.3 KB | +8.6 KB | +7.7 KB |
| all | 454.6 KB | 148.8 KB | +145.0 KB | +2.4 KB |
<!-- /size-table -->
