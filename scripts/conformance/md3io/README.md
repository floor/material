# md3.io token exports

`export-families.py` writes the md3.io family exports (`<family>-family.json`, schema 4) from the
conformance matrix records, the token generator and the pinned M3 snapshots; run it as
`M3_MATRIX_WORKTREE=<checkout> M3_EXPORT_OUT=<output dir> python3 -I scripts/conformance/md3io/export-families.py`.

`combine-buttons-all.py` then builds `buttons-family-all.json` from the eight button-family files
in the same output directory; run it the same way after the export.

Schema 4 adds the `accepted-deviation` material status: a row the accepted-deviation ruling
covers as a deliberate deviation from M3 (the surface-tint overlay, replaced by the surface-container roles this library
paints directly). Such a row stays in the denominator, is never counted as measured, and carries
its reason and the issue that tracks it.

`export-families.py` reads only the committed repository inputs (`conformance/reference-pins.json`,
the sha256-verified M3 catalogue and Flutter token pins, `conformance/compose-tokens-1.5.0.json`,
and `conformance/matrix/*.json` at `M3_MATRIX_REF`) and fails loudly if any required input is missing,
its pin sha256 does not match, or the token generator / reference resolver fails.

It writes `totals.json` next to the family files and prints the gate-log totals line. `totals.json`
carries top-level `material` (`commit`, and `branch` when known from `M3_MATERIAL_BRANCH` or a named
`M3_MATRIX_REF`; omitted on a detached `HEAD` or bare SHA) and `generatedAt` (ISO-8601 UTC; set
`M3_EXPORT_GENERATED_AT` in the publisher so `totals.json` and `head.json` share the same timestamp).
Those global totals count each unique `md.comp.*` token key once across all family pages (measured once if any
family page measured it):

`denominator = measured + notYetMeasured + notMeasurable + notImplemented + acceptedDeviation`

Keys whose deduplicated status is `not-applicable` or `no-value` stay outside `denominator` and are
reported separately (`excludedNotApplicable`, `excludedNoValue`). An unbound token whose committed M3
catalogue value is `null` yields `no-value` (outside `denominator`); a bound token whose committed
catalogue value is `null` stays `measured` (in `denominator`) only when its matrix row cites an
`m3.material.io` specification page value and read date. Tokens with non-null catalogue values
(including resolved typescale references and palette references) remain in `denominator`. The
per-family files keep every entry — a token legitimately appears on two pages.
