# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at c25bbe85b on 2026-12-27. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.5 KB | 3.8 KB | — |  |
| badge | 17.3 KB | 6.1 KB | +2.3 KB |  |
| bottom-app-bar | 13.2 KB | 5.1 KB | +1.2 KB |  |
| bottom-sheet | 28.4 KB | 10.4 KB | +6.6 KB |  |
| side-sheet | 34.0 KB | 12.3 KB | +8.5 KB | +6.9 KB |
| button | 22.7 KB | 8.5 KB | +4.7 KB | +8.6 KB |
| button-group | 41.5 KB | 14.5 KB | +10.7 KB | +16.6 KB |
| card | 25.7 KB | 9.1 KB | +5.2 KB | +11.2 KB |
| carousel | 64.9 KB | 25.5 KB | +21.7 KB |  |
| scroll-field | 31.6 KB | 12.1 KB | +8.2 KB |  |
| checkbox | 19.6 KB | 6.9 KB | +3.1 KB |  |
| chips | 31.1 KB | 10.5 KB | +6.6 KB |  |
| datepicker | 46.8 KB | 16.6 KB | +12.8 KB |  |
| dialog | 48.3 KB | 16.6 KB | +12.8 KB | +15.0 KB |
| divider | 11.6 KB | 4.6 KB | +0.7 KB |  |
| drawer | 34.5 KB | 12.5 KB | +8.7 KB |  |
| fab | 18.4 KB | 6.7 KB | +2.9 KB |  |
| fab-menu | 33.3 KB | 12.3 KB | +8.5 KB | +16.7 KB |
| extended-fab | 21.0 KB | 7.5 KB | +3.7 KB |  |
| icon-button | 23.7 KB | 8.6 KB | +4.8 KB | +7.0 KB |
| list | 25.6 KB | 9.2 KB | +5.4 KB |  |
| menu | 60.7 KB | 19.7 KB | +15.9 KB | +2.5 KB |
| navigation-bar | 18.2 KB | 6.9 KB | +3.0 KB |  |
| navigation-rail | 24.6 KB | 9.1 KB | +5.2 KB |  |
| progress | 34.2 KB | 12.7 KB | +8.8 KB |  |
| loading-indicator | 25.8 KB | 10.5 KB | +6.7 KB |  |
| split-button | 29.5 KB | 11.1 KB | +7.3 KB | +24.9 KB |
| radios | 17.1 KB | 6.0 KB | +2.2 KB |  |
| search | 37.7 KB | 12.9 KB | +9.1 KB |  |
| segmented-button | 19.6 KB | 7.5 KB | +3.7 KB |  |
| select | 53.3 KB | 17.6 KB | +13.7 KB | +19.1 KB |
| slider | 39.5 KB | 14.0 KB | +10.1 KB |  |
| snackbar | 39.1 KB | 14.1 KB | +10.3 KB | +15.0 KB |
| switch | 23.7 KB | 8.0 KB | +4.1 KB |  |
| tabs | 43.0 KB | 14.7 KB | +10.8 KB | +8.6 KB |
| text-field | 37.9 KB | 12.4 KB | +8.5 KB | +2.0 KB |
| timepicker | 79.2 KB | 27.9 KB | +24.1 KB |  |
| top-app-bar | 15.4 KB | 5.8 KB | +2.0 KB |  |
| tooltip | 43.1 KB | 14.4 KB | +10.5 KB |  |
| toolbar | 35.8 KB | 12.9 KB | +9.1 KB | +15.1 KB |
| all | 568.8 KB | 183.3 KB | +179.5 KB | +6.5 KB |
<!-- /size-table -->
