# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 209783ce on 2026-11-29. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.0 KB | 3.6 KB | — |  |
| badge | 16.8 KB | 5.8 KB | +2.2 KB |  |
| bottom-app-bar | 12.6 KB | 4.7 KB | +1.1 KB |  |
| bottom-sheet | 22.9 KB | 8.6 KB | +5.0 KB |  |
| side-sheet | 19.2 KB | 7.1 KB | +3.5 KB |  |
| button | 23.5 KB | 8.2 KB | +4.6 KB | +7.0 KB |
| button-group | 38.2 KB | 12.7 KB | +9.1 KB | +7.0 KB |
| card | 22.1 KB | 7.6 KB | +4.0 KB | +10.0 KB |
| carousel | 35.2 KB | 12.9 KB | +9.3 KB |  |
| checkbox | 17.7 KB | 6.2 KB | +2.6 KB |  |
| chips | 29.7 KB | 9.9 KB | +6.3 KB |  |
| datepicker | 37.8 KB | 13.5 KB | +9.9 KB |  |
| dialog | 39.2 KB | 13.0 KB | +9.4 KB | +7.0 KB |
| divider | 11.1 KB | 4.3 KB | +0.7 KB |  |
| drawer | 29.2 KB | 10.6 KB | +7.0 KB |  |
| fab | 16.8 KB | 6.1 KB | +2.5 KB |  |
| fab-menu | 30.8 KB | 10.9 KB | +7.3 KB | +11.3 KB |
| extended-fab | 19.3 KB | 6.8 KB | +3.2 KB |  |
| icon-button | 20.4 KB | 7.0 KB | +3.4 KB |  |
| list | 21.9 KB | 7.8 KB | +4.2 KB |  |
| menu | 42.2 KB | 14.0 KB | +10.4 KB | +2.1 KB |
| navigation-bar | 17.5 KB | 6.5 KB | +2.9 KB |  |
| navigation-rail | 20.0 KB | 7.4 KB | +3.8 KB |  |
| progress | 30.5 KB | 11.2 KB | +7.6 KB |  |
| loading-indicator | 24.1 KB | 9.8 KB | +6.2 KB |  |
| split-button | 29.1 KB | 10.3 KB | +6.7 KB | +18.0 KB |
| radios | 16.4 KB | 5.7 KB | +2.1 KB |  |
| search | 33.7 KB | 11.5 KB | +7.9 KB |  |
| select | 43.0 KB | 14.0 KB | +10.4 KB | +11.4 KB |
| slider | 36.2 KB | 12.7 KB | +9.1 KB |  |
| snackbar | 38.4 KB | 13.2 KB | +9.6 KB | +7.0 KB |
| switch | 20.1 KB | 6.8 KB | +3.2 KB |  |
| tabs | 43.4 KB | 14.2 KB | +10.6 KB | +7.0 KB |
| text-field | 29.6 KB | 9.4 KB | +5.8 KB |  |
| timepicker | 34.3 KB | 11.9 KB | +8.3 KB |  |
| top-app-bar | 14.1 KB | 5.0 KB | +1.4 KB |  |
| tooltip | 20.3 KB | 7.3 KB | +3.7 KB |  |
| toolbar | 35.0 KB | 12.0 KB | +8.4 KB | +7.0 KB |
| all | 414.5 KB | 132.2 KB | +128.6 KB | +2.1 KB |
<!-- /size-table -->
