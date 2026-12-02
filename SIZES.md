# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 559dbf8ba on 2026-12-01. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.3 KB | 3.7 KB | — |  |
| badge | 17.0 KB | 5.9 KB | +2.2 KB |  |
| bottom-app-bar | 12.8 KB | 4.8 KB | +1.1 KB |  |
| bottom-sheet | 23.4 KB | 8.8 KB | +5.1 KB |  |
| side-sheet | 19.8 KB | 7.4 KB | +3.6 KB |  |
| button | 23.7 KB | 8.4 KB | +4.6 KB | +7.0 KB |
| button-group | 42.1 KB | 14.2 KB | +10.5 KB | +7.0 KB |
| card | 22.9 KB | 7.9 KB | +4.2 KB | +10.0 KB |
| carousel | 38.0 KB | 14.0 KB | +10.3 KB |  |
| checkbox | 18.0 KB | 6.3 KB | +2.6 KB |  |
| chips | 30.1 KB | 10.0 KB | +6.3 KB |  |
| datepicker | 38.0 KB | 13.6 KB | +9.9 KB |  |
| dialog | 39.6 KB | 13.2 KB | +9.5 KB | +7.0 KB |
| divider | 11.4 KB | 4.4 KB | +0.7 KB |  |
| drawer | 31.7 KB | 11.5 KB | +7.7 KB |  |
| fab | 17.2 KB | 6.3 KB | +2.5 KB |  |
| fab-menu | 32.0 KB | 11.3 KB | +7.6 KB | +12.0 KB |
| extended-fab | 19.7 KB | 7.0 KB | +3.3 KB |  |
| icon-button | 20.8 KB | 7.2 KB | +3.5 KB |  |
| list | 22.6 KB | 8.1 KB | +4.3 KB |  |
| menu | 43.4 KB | 14.4 KB | +10.7 KB | +2.4 KB |
| navigation-bar | 17.8 KB | 6.7 KB | +3.0 KB |  |
| navigation-rail | 20.3 KB | 7.5 KB | +3.8 KB |  |
| progress | 30.7 KB | 11.3 KB | +7.6 KB |  |
| loading-indicator | 24.3 KB | 9.9 KB | +6.2 KB |  |
| split-button | 30.2 KB | 10.8 KB | +7.1 KB | +18.7 KB |
| radios | 16.7 KB | 5.8 KB | +2.1 KB |  |
| search | 35.2 KB | 12.0 KB | +8.3 KB |  |
| select | 43.7 KB | 14.3 KB | +10.6 KB | +12.1 KB |
| slider | 36.5 KB | 12.8 KB | +9.1 KB |  |
| snackbar | 38.7 KB | 13.4 KB | +9.7 KB | +7.0 KB |
| switch | 20.4 KB | 6.9 KB | +3.2 KB |  |
| tabs | 43.6 KB | 14.3 KB | +10.6 KB | +7.0 KB |
| text-field | 29.8 KB | 9.5 KB | +5.8 KB |  |
| timepicker | 34.8 KB | 12.1 KB | +8.4 KB |  |
| top-app-bar | 14.7 KB | 5.3 KB | +1.6 KB |  |
| tooltip | 20.8 KB | 7.5 KB | +3.8 KB |  |
| toolbar | 35.2 KB | 12.1 KB | +8.4 KB | +7.0 KB |
| all | 428.0 KB | 137.4 KB | +133.7 KB | +2.4 KB |
<!-- /size-table -->
