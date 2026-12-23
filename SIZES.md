# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 48acfb21b on 2026-12-21. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.5 KB | 3.8 KB | — |  |
| badge | 17.3 KB | 6.1 KB | +2.3 KB |  |
| bottom-app-bar | 13.2 KB | 5.1 KB | +1.2 KB |  |
| bottom-sheet | 25.5 KB | 9.6 KB | +5.8 KB |  |
| side-sheet | 33.3 KB | 12.0 KB | +8.2 KB | +4.5 KB |
| button | 22.0 KB | 8.3 KB | +4.4 KB | +8.6 KB |
| button-group | 40.7 KB | 14.2 KB | +10.4 KB | +14.3 KB |
| card | 25.2 KB | 8.9 KB | +5.0 KB | +11.1 KB |
| carousel | 64.9 KB | 25.5 KB | +21.7 KB |  |
| scroll-field | 30.9 KB | 11.9 KB | +8.1 KB |  |
| checkbox | 19.6 KB | 6.9 KB | +3.1 KB |  |
| chips | 30.4 KB | 10.2 KB | +6.4 KB |  |
| datepicker | 46.4 KB | 16.4 KB | +12.6 KB |  |
| dialog | 46.8 KB | 16.0 KB | +12.2 KB | +12.6 KB |
| divider | 11.6 KB | 4.6 KB | +0.7 KB |  |
| drawer | 33.8 KB | 12.3 KB | +8.4 KB |  |
| fab | 17.7 KB | 6.5 KB | +2.7 KB |  |
| fab-menu | 32.5 KB | 12.0 KB | +8.1 KB | +13.3 KB |
| extended-fab | 20.4 KB | 7.2 KB | +3.4 KB |  |
| icon-button | 22.9 KB | 8.3 KB | +4.5 KB | +4.7 KB |
| list | 23.3 KB | 8.4 KB | +4.6 KB |  |
| menu | 49.8 KB | 16.4 KB | +12.5 KB | +2.5 KB |
| navigation-bar | 18.1 KB | 6.8 KB | +3.0 KB |  |
| navigation-rail | 24.5 KB | 9.0 KB | +5.2 KB |  |
| progress | 34.2 KB | 12.7 KB | +8.8 KB |  |
| loading-indicator | 25.8 KB | 10.5 KB | +6.7 KB |  |
| split-button | 28.7 KB | 10.7 KB | +6.9 KB | +21.6 KB |
| radios | 17.1 KB | 6.0 KB | +2.2 KB |  |
| search | 36.7 KB | 12.6 KB | +8.8 KB |  |
| segmented-button | 19.1 KB | 7.3 KB | +3.5 KB |  |
| select | 51.6 KB | 17.0 KB | +13.2 KB | +15.7 KB |
| slider | 39.3 KB | 13.9 KB | +10.1 KB |  |
| snackbar | 38.3 KB | 13.8 KB | +9.9 KB | +12.6 KB |
| switch | 23.7 KB | 8.0 KB | +4.1 KB |  |
| tabs | 42.0 KB | 14.3 KB | +10.5 KB | +8.6 KB |
| text-field | 36.6 KB | 11.9 KB | +8.1 KB | +2.0 KB |
| timepicker | 78.1 KB | 27.6 KB | +23.7 KB |  |
| top-app-bar | 15.4 KB | 5.8 KB | +2.0 KB |  |
| tooltip | 34.6 KB | 11.8 KB | +8.0 KB |  |
| toolbar | 35.1 KB | 12.6 KB | +8.8 KB | +12.7 KB |
| all | 545.5 KB | 176.0 KB | +172.2 KB | +6.5 KB |
<!-- /size-table -->
