# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 356b79064 on 2026-12-12. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.4 KB | 3.8 KB | — |  |
| badge | 17.2 KB | 6.0 KB | +2.2 KB |  |
| bottom-app-bar | 13.1 KB | 5.0 KB | +1.2 KB |  |
| bottom-sheet | 24.8 KB | 9.4 KB | +5.6 KB |  |
| side-sheet | 21.2 KB | 7.9 KB | +4.2 KB |  |
| button | 23.4 KB | 8.5 KB | +4.8 KB | +8.0 KB |
| button-group | 42.0 KB | 14.5 KB | +10.7 KB | +12.8 KB |
| card | 23.5 KB | 8.2 KB | +4.5 KB | +11.0 KB |
| carousel | 56.1 KB | 22.0 KB | +18.3 KB |  |
| checkbox | 18.7 KB | 6.6 KB | +2.9 KB |  |
| chips | 30.2 KB | 10.1 KB | +6.4 KB |  |
| datepicker | 46.2 KB | 16.3 KB | +12.6 KB |  |
| dialog | 41.0 KB | 14.0 KB | +10.3 KB | +8.0 KB |
| divider | 11.5 KB | 4.5 KB | +0.7 KB |  |
| drawer | 33.6 KB | 12.2 KB | +8.4 KB |  |
| fab | 17.5 KB | 6.4 KB | +2.6 KB |  |
| fab-menu | 31.9 KB | 11.7 KB | +7.9 KB | +12.6 KB |
| extended-fab | 20.2 KB | 7.1 KB | +3.4 KB |  |
| icon-button | 22.8 KB | 8.2 KB | +4.4 KB | +3.7 KB |
| list | 23.1 KB | 8.3 KB | +4.5 KB |  |
| menu | 46.8 KB | 15.7 KB | +11.9 KB | +2.4 KB |
| navigation-bar | 17.9 KB | 6.8 KB | +3.0 KB |  |
| navigation-rail | 22.0 KB | 8.2 KB | +4.5 KB |  |
| progress | 33.9 KB | 12.5 KB | +8.7 KB |  |
| loading-indicator | 25.6 KB | 10.4 KB | +6.7 KB |  |
| split-button | 29.9 KB | 10.9 KB | +7.2 KB | +20.3 KB |
| radios | 16.9 KB | 5.9 KB | +2.2 KB |  |
| search | 36.5 KB | 12.5 KB | +8.8 KB |  |
| segmented-button | 18.9 KB | 7.2 KB | +3.4 KB |  |
| select | 46.3 KB | 15.2 KB | +11.4 KB | +13.4 KB |
| slider | 38.4 KB | 13.6 KB | +9.8 KB |  |
| snackbar | 39.7 KB | 14.1 KB | +10.3 KB | +11.1 KB |
| switch | 21.4 KB | 7.2 KB | +3.5 KB |  |
| tabs | 43.3 KB | 14.5 KB | +10.8 KB | +8.0 KB |
| text-field | 32.1 KB | 10.2 KB | +6.4 KB |  |
| timepicker | 54.4 KB | 19.1 KB | +15.3 KB |  |
| top-app-bar | 15.1 KB | 5.7 KB | +1.9 KB |  |
| tooltip | 21.7 KB | 7.9 KB | +4.1 KB |  |
| toolbar | 36.1 KB | 12.8 KB | +9.0 KB | +11.3 KB |
| all | 503.4 KB | 162.1 KB | +158.3 KB | +4.2 KB |
<!-- /size-table -->
