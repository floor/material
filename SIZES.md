# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at e89f2bab1 on 2026-12-20. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.4 KB | 3.8 KB | — |  |
| badge | 17.2 KB | 6.0 KB | +2.3 KB |  |
| bottom-app-bar | 13.1 KB | 5.0 KB | +1.2 KB |  |
| bottom-sheet | 25.3 KB | 9.6 KB | +5.8 KB |  |
| side-sheet | 22.0 KB | 8.2 KB | +4.4 KB |  |
| button | 23.4 KB | 8.5 KB | +4.8 KB | +8.2 KB |
| button-group | 42.1 KB | 14.5 KB | +10.7 KB | +12.9 KB |
| card | 25.1 KB | 8.8 KB | +5.1 KB | +11.1 KB |
| carousel | 64.7 KB | 25.4 KB | +21.7 KB |  |
| scroll-field | 30.9 KB | 11.9 KB | +8.1 KB |  |
| checkbox | 18.8 KB | 6.6 KB | +2.9 KB |  |
| chips | 30.3 KB | 10.1 KB | +6.4 KB |  |
| datepicker | 46.2 KB | 16.4 KB | +12.6 KB |  |
| dialog | 41.7 KB | 14.2 KB | +10.4 KB | +8.2 KB |
| divider | 11.5 KB | 4.5 KB | +0.7 KB |  |
| drawer | 33.6 KB | 12.2 KB | +8.4 KB |  |
| fab | 17.6 KB | 6.4 KB | +2.6 KB |  |
| fab-menu | 32.1 KB | 11.8 KB | +8.0 KB | +13.3 KB |
| extended-fab | 20.3 KB | 7.2 KB | +3.4 KB |  |
| icon-button | 22.8 KB | 8.2 KB | +4.5 KB | +3.7 KB |
| list | 23.2 KB | 8.3 KB | +4.6 KB |  |
| menu | 49.6 KB | 16.3 KB | +12.5 KB | +2.5 KB |
| navigation-bar | 18.0 KB | 6.8 KB | +3.0 KB |  |
| navigation-rail | 22.6 KB | 8.3 KB | +4.6 KB |  |
| progress | 34.2 KB | 12.6 KB | +8.9 KB |  |
| loading-indicator | 25.7 KB | 10.4 KB | +6.7 KB |  |
| split-button | 30.1 KB | 11.0 KB | +7.2 KB | +21.2 KB |
| radios | 17.0 KB | 6.0 KB | +2.2 KB |  |
| search | 36.6 KB | 12.5 KB | +8.8 KB |  |
| segmented-button | 19.0 KB | 7.2 KB | +3.5 KB |  |
| select | 48.3 KB | 15.9 KB | +12.1 KB | +15.7 KB |
| slider | 38.9 KB | 13.7 KB | +10.0 KB |  |
| snackbar | 39.7 KB | 14.1 KB | +10.3 KB | +11.3 KB |
| switch | 22.2 KB | 7.5 KB | +3.7 KB |  |
| tabs | 43.4 KB | 14.6 KB | +10.8 KB | +8.2 KB |
| text-field | 34.2 KB | 11.0 KB | +7.3 KB | +2.0 KB |
| timepicker | 77.9 KB | 27.5 KB | +23.7 KB |  |
| top-app-bar | 15.3 KB | 5.7 KB | +2.0 KB |  |
| tooltip | 21.7 KB | 7.9 KB | +4.1 KB |  |
| toolbar | 36.4 KB | 12.9 KB | +9.2 KB | +11.4 KB |
| all | 533.7 KB | 171.9 KB | +168.1 KB | +6.0 KB |
<!-- /size-table -->
