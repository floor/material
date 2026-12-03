# Component sizes

Measured by `bun run size` (scripts/size.ts). Each row imports only that
component's factories from the package entry, the way a consumer does, and
the numbers are what a bundler keeps. Minified and Gzipped are the initial
graph — the static chunks the import pulls in before any lazy load.
Deferred is the gzip of the chunks reached only through `import()`, which
loads on demand. `vs core` is the gzipped delta against the `core` kernel
(`pipe`, `createBase`, `withElement`) that every component starts from. A
scenario that carries another component's code fails the run, not this table.

Measured at 60e27827a on 2026-12-03. Regenerate with
`bun run size --markdown > SIZES.md` on the release candidate.

<!-- size-table -->
| Component | Minified | Gzipped | vs core | Deferred |
| --- | ---: | ---: | ---: | ---: |
| core | 9.3 KB | 3.7 KB | — |  |
| badge | 17.1 KB | 5.9 KB | +2.2 KB |  |
| bottom-app-bar | 12.8 KB | 4.9 KB | +1.1 KB |  |
| bottom-sheet | 23.5 KB | 8.9 KB | +5.1 KB |  |
| side-sheet | 19.8 KB | 7.4 KB | +3.6 KB |  |
| button | 24.3 KB | 8.6 KB | +4.9 KB | +7.6 KB |
| button-group | 42.7 KB | 14.5 KB | +10.7 KB | +7.6 KB |
| card | 23.3 KB | 8.0 KB | +4.3 KB | +10.7 KB |
| carousel | 38.0 KB | 14.0 KB | +10.3 KB |  |
| checkbox | 18.3 KB | 6.5 KB | +2.7 KB |  |
| chips | 30.1 KB | 10.0 KB | +6.3 KB |  |
| datepicker | 40.9 KB | 14.5 KB | +10.7 KB |  |
| dialog | 40.3 KB | 13.5 KB | +9.7 KB | +7.6 KB |
| divider | 11.4 KB | 4.5 KB | +0.7 KB |  |
| drawer | 31.7 KB | 11.5 KB | +7.7 KB |  |
| fab | 17.3 KB | 6.3 KB | +2.6 KB |  |
| fab-menu | 32.3 KB | 11.4 KB | +7.7 KB | +12.0 KB |
| extended-fab | 20.0 KB | 7.1 KB | +3.3 KB |  |
| icon-button | 20.9 KB | 7.3 KB | +3.5 KB |  |
| list | 22.6 KB | 8.1 KB | +4.3 KB |  |
| menu | 43.4 KB | 14.5 KB | +10.8 KB | +2.4 KB |
| navigation-bar | 17.8 KB | 6.7 KB | +3.0 KB |  |
| navigation-rail | 20.3 KB | 7.5 KB | +3.8 KB |  |
| progress | 32.4 KB | 12.0 KB | +8.3 KB |  |
| loading-indicator | 25.1 KB | 10.2 KB | +6.5 KB |  |
| split-button | 30.9 KB | 11.0 KB | +7.3 KB | +19.3 KB |
| radios | 16.7 KB | 5.8 KB | +2.1 KB |  |
| search | 35.2 KB | 12.0 KB | +8.3 KB |  |
| select | 44.1 KB | 14.4 KB | +10.7 KB | +12.1 KB |
| slider | 37.6 KB | 13.2 KB | +9.5 KB |  |
| snackbar | 39.4 KB | 13.7 KB | +9.9 KB | +7.6 KB |
| switch | 20.7 KB | 7.0 KB | +3.3 KB |  |
| tabs | 44.2 KB | 14.6 KB | +10.9 KB | +7.6 KB |
| text-field | 30.1 KB | 9.6 KB | +5.9 KB |  |
| timepicker | 34.8 KB | 12.1 KB | +8.4 KB |  |
| top-app-bar | 14.8 KB | 5.5 KB | +1.8 KB |  |
| tooltip | 20.8 KB | 7.5 KB | +3.8 KB |  |
| toolbar | 35.8 KB | 12.4 KB | +8.6 KB | +7.6 KB |
| all | 434.1 KB | 139.6 KB | +135.9 KB | +2.4 KB |
<!-- /size-table -->
