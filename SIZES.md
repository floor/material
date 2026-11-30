# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at bbd809fbb on 2026-11-30. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.2 KB | 3.7 KB | — |  |
| badge | 17.0 KB | 5.9 KB | +2.2 KB |  |
| bottom-app-bar | 12.7 KB | 4.8 KB | +1.1 KB |  |
| bottom-sheet | 23.0 KB | 8.7 KB | +5.0 KB |  |
| side-sheet | 19.4 KB | 7.2 KB | +3.5 KB |  |
| button | 23.7 KB | 8.3 KB | +4.6 KB | +7.0 KB |
| button-group | 38.6 KB | 12.8 KB | +9.1 KB | +7.0 KB |
| card | 22.2 KB | 7.7 KB | +4.0 KB | +10.0 KB |
| carousel | 35.4 KB | 13.0 KB | +9.3 KB |  |
| checkbox | 17.9 KB | 6.3 KB | +2.6 KB |  |
| chips | 29.8 KB | 9.9 KB | +6.3 KB |  |
| datepicker | 38.0 KB | 13.5 KB | +9.9 KB |  |
| dialog | 39.4 KB | 13.1 KB | +9.4 KB | +7.0 KB |
| divider | 11.3 KB | 4.4 KB | +0.7 KB |  |
| drawer | 29.4 KB | 10.7 KB | +7.0 KB |  |
| fab | 17.0 KB | 6.1 KB | +2.4 KB |  |
| fab-menu | 31.1 KB | 10.9 KB | +7.3 KB | +11.5 KB |
| extended-fab | 19.5 KB | 6.8 KB | +3.2 KB |  |
| icon-button | 20.5 KB | 7.1 KB | +3.4 KB |  |
| list | 22.1 KB | 7.9 KB | +4.2 KB |  |
| menu | 42.9 KB | 14.2 KB | +10.5 KB | +2.1 KB |
| navigation-bar | 17.6 KB | 6.6 KB | +2.9 KB |  |
| navigation-rail | 20.1 KB | 7.4 KB | +3.8 KB |  |
| progress | 30.6 KB | 11.3 KB | +7.6 KB |  |
| loading-indicator | 24.3 KB | 9.9 KB | +6.2 KB |  |
| split-button | 29.2 KB | 10.3 KB | +6.7 KB | +18.2 KB |
| radios | 16.6 KB | 5.8 KB | +2.1 KB |  |
| search | 33.9 KB | 11.6 KB | +7.9 KB |  |
| select | 43.2 KB | 14.0 KB | +10.4 KB | +11.6 KB |
| slider | 36.3 KB | 12.7 KB | +9.1 KB |  |
| snackbar | 38.6 KB | 13.3 KB | +9.6 KB | +7.0 KB |
| switch | 20.3 KB | 6.9 KB | +3.2 KB |  |
| tabs | 43.6 KB | 14.3 KB | +10.6 KB | +7.0 KB |
| text-field | 29.7 KB | 9.5 KB | +5.8 KB |  |
| timepicker | 34.5 KB | 12.0 KB | +8.3 KB |  |
| top-app-bar | 14.2 KB | 5.1 KB | +1.4 KB |  |
| tooltip | 20.5 KB | 7.4 KB | +3.7 KB |  |
| toolbar | 35.2 KB | 12.1 KB | +8.4 KB | +7.0 KB |
| all | 415.3 KB | 132.5 KB | +128.8 KB | +2.1 KB |
<!-- /size-table -->
