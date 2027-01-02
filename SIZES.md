# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at f346e18bb on 2027-01-02. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.5 KB | 3.8 KB | — |  |
| badge | 17.4 KB | 6.1 KB | +2.3 KB |  |
| bottom-app-bar | 13.3 KB | 5.1 KB | +1.3 KB |  |
| bottom-sheet | 28.5 KB | 10.5 KB | +6.7 KB |  |
| side-sheet | 34.6 KB | 12.5 KB | +8.7 KB | +6.7 KB |
| button | 23.0 KB | 8.7 KB | +4.8 KB | +8.7 KB |
| button-group | 42.6 KB | 15.0 KB | +11.2 KB | +16.5 KB |
| card | 25.8 KB | 9.1 KB | +5.3 KB | +11.4 KB |
| carousel | 64.9 KB | 25.6 KB | +21.7 KB |  |
| scroll-field | 31.8 KB | 12.2 KB | +8.3 KB |  |
| checkbox | 19.7 KB | 6.9 KB | +3.1 KB |  |
| chips | 31.2 KB | 10.5 KB | +6.7 KB |  |
| datepicker | 47.8 KB | 17.0 KB | +13.1 KB |  |
| dialog | 49.2 KB | 17.0 KB | +13.1 KB | +14.9 KB |
| divider | 11.7 KB | 4.6 KB | +0.8 KB |  |
| drawer | 34.6 KB | 12.6 KB | +8.7 KB |  |
| fab | 18.6 KB | 6.8 KB | +3.0 KB |  |
| fab-menu | 34.1 KB | 12.6 KB | +8.8 KB | +17.1 KB |
| extended-fab | 21.2 KB | 7.6 KB | +3.7 KB |  |
| icon-button | 24.3 KB | 8.8 KB | +5.0 KB | +6.9 KB |
| list | 25.7 KB | 9.3 KB | +5.4 KB |  |
| menu | 63.0 KB | 20.5 KB | +16.7 KB | +2.5 KB |
| navigation-bar | 18.3 KB | 6.9 KB | +3.1 KB |  |
| navigation-rail | 25.6 KB | 9.4 KB | +5.5 KB |  |
| progress | 34.7 KB | 12.8 KB | +8.9 KB |  |
| loading-indicator | 25.9 KB | 10.6 KB | +6.7 KB |  |
| split-button | 30.2 KB | 11.4 KB | +7.6 KB | +25.5 KB |
| radios | 17.3 KB | 6.1 KB | +2.2 KB |  |
| search | 38.0 KB | 13.0 KB | +9.2 KB |  |
| segmented-button | 19.7 KB | 7.5 KB | +3.7 KB |  |
| select | 54.7 KB | 18.0 KB | +14.2 KB | +19.6 KB |
| slider | 40.2 KB | 14.3 KB | +10.4 KB |  |
| snackbar | 39.9 KB | 14.4 KB | +10.6 KB | +14.9 KB |
| switch | 23.8 KB | 8.0 KB | +4.2 KB |  |
| tabs | 43.4 KB | 14.9 KB | +11.0 KB | +8.7 KB |
| text-field | 38.0 KB | 12.4 KB | +8.6 KB | +2.0 KB |
| timepicker | 81.3 KB | 28.6 KB | +24.8 KB |  |
| top-app-bar | 15.5 KB | 5.9 KB | +2.0 KB |  |
| tooltip | 43.2 KB | 14.4 KB | +10.6 KB |  |
| toolbar | 36.6 KB | 13.3 KB | +9.5 KB | +15.1 KB |
| all | 577.6 KB | 186.4 KB | +182.6 KB | +6.5 KB |
<!-- /size-table -->
