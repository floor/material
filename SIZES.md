# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at be52d7a5f8 on 2026-12-10. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.4 KB | 3.8 KB | — |  |
| badge | 17.2 KB | 6.0 KB | +2.2 KB |  |
| bottom-app-bar | 13.1 KB | 5.0 KB | +1.2 KB |  |
| bottom-sheet | 23.6 KB | 8.9 KB | +5.1 KB |  |
| side-sheet | 19.9 KB | 7.4 KB | +3.7 KB |  |
| button | 23.4 KB | 8.5 KB | +4.8 KB | +8.0 KB |
| button-group | 41.8 KB | 14.4 KB | +10.6 KB | +12.8 KB |
| card | 23.5 KB | 8.2 KB | +4.5 KB | +11.0 KB |
| carousel | 54.2 KB | 21.3 KB | +17.6 KB |  |
| checkbox | 18.7 KB | 6.6 KB | +2.9 KB |  |
| chips | 30.2 KB | 10.1 KB | +6.4 KB |  |
| datepicker | 43.7 KB | 15.4 KB | +11.6 KB |  |
| dialog | 39.7 KB | 13.5 KB | +9.8 KB | +8.0 KB |
| divider | 11.5 KB | 4.5 KB | +0.7 KB |  |
| drawer | 32.4 KB | 11.7 KB | +8.0 KB |  |
| fab | 17.5 KB | 6.4 KB | +2.6 KB |  |
| fab-menu | 31.9 KB | 11.7 KB | +7.9 KB | +12.6 KB |
| extended-fab | 20.2 KB | 7.1 KB | +3.4 KB |  |
| icon-button | 22.5 KB | 8.1 KB | +4.3 KB | +3.8 KB |
| list | 23.1 KB | 8.3 KB | +4.5 KB |  |
| menu | 46.6 KB | 15.6 KB | +11.9 KB | +2.4 KB |
| navigation-bar | 17.9 KB | 6.8 KB | +3.0 KB |  |
| navigation-rail | 20.4 KB | 7.6 KB | +3.8 KB |  |
| progress | 33.9 KB | 12.5 KB | +8.7 KB |  |
| loading-indicator | 25.6 KB | 10.4 KB | +6.7 KB |  |
| split-button | 29.9 KB | 10.9 KB | +7.2 KB | +20.3 KB |
| radios | 16.9 KB | 5.9 KB | +2.2 KB |  |
| search | 36.0 KB | 12.3 KB | +8.5 KB |  |
| segmented-button | 18.9 KB | 7.2 KB | +3.4 KB |  |
| select | 46.3 KB | 15.2 KB | +11.4 KB | +13.4 KB |
| slider | 38.4 KB | 13.5 KB | +9.8 KB |  |
| snackbar | 39.4 KB | 14.0 KB | +10.2 KB | +11.2 KB |
| switch | 21.4 KB | 7.2 KB | +3.5 KB |  |
| tabs | 43.3 KB | 14.5 KB | +10.8 KB | +8.0 KB |
| text-field | 32.1 KB | 10.2 KB | +6.4 KB |  |
| timepicker | 52.1 KB | 18.3 KB | +14.6 KB |  |
| top-app-bar | 15.1 KB | 5.7 KB | +1.9 KB |  |
| tooltip | 21.7 KB | 7.9 KB | +4.1 KB |  |
| toolbar | 35.8 KB | 12.7 KB | +8.9 KB | +11.4 KB |
| all | 500.3 KB | 160.8 KB | +157.1 KB | +4.2 KB |
<!-- /size-table -->
