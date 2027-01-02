# md3.io token exports

Run the same command as the conformance export workflow from a clean checkout of
`next` with dependencies installed. Use a fresh directory for each export.

```sh
out=$(mktemp -d)
M3_EXPORT_OUT="$out" M3_MATRIX_REF=HEAD M3_MATERIAL_BRANCH=next python3 -I scripts/conformance/md3io/export-families.py
```

The exporter writes the family files (schema 4) and `totals.json` (schema 1), verifies
the counts, then writes `head.json` (schema 2). The manifest lists the SHA-256 digest of
each payload and shares the commit, branch and UTC timestamp with the totals. A detached
checkout needs an explicit branch for the manifest. Each push to `next` saves this directory
as the `md3io-export` artifact for 30 days. The site builds from its own checkout.

`combine-buttons-all.py` then builds `buttons-family-all.json` from the eight button-family files
in the same output directory; run it the same way after the export.

Schema 4 adds the `accepted-deviation` material status: a row the accepted-deviation ruling
covers as a deliberate deviation from M3 (the surface-tint overlay, replaced by the surface-container roles this library
paints directly). Such a row stays in the denominator, is never counted as measured, and carries
its reason and the issue that tracks it.

The `text-fields` rows covered by `select-field-parity:check` are audited row by row in
`select_parity.py`. A mapped row is `match` with material `method: "parity"` and copies the
green text-field or menu matrix row it was checked against; directly asserted select values
(menu selected container, baseline-only select colours) carry the asserted value and a direct
`select-field-parity:check` reason. Leading-icon tokens the select API does not offer are
`notImplemented`, and non-editable select caret tokens are `notApplicable`, both with explicit
reasons. A measured mismatch (outlined select error-hover paints no state layer while the M3
baseline select table specifies on-surface at 0.08) is `differs` with the measured evidence
and M3 reference in its reason, tracked as #2311 (fix planned for 3.23.17). The family and totals count objects carry `parity` as the source count of those
measured rows (a subset, not a separate bucket). The parity gate is fail-closed: if the check
is missing or removed from its registrations, the spec no longer compares a needed field, or
a mapped source row is red or missing, its rows stay `notYetMeasured` with an explicit reason.

`export-families.py` reads only the committed repository inputs (`conformance/reference-pins.json`,
the sha256-verified M3 catalogue and Flutter token pins, `conformance/compose-tokens-1.5.0.json`,
and `conformance/matrix/*.json` at `M3_MATRIX_REF`) and fails loudly if any required input is missing,
its pin sha256 does not match, or the token generator / reference resolver fails.

It writes `totals.json` next to the family files and prints the gate-log totals line. Both
`totals.json` and every `<family>-family.json` file's `counts` object are derived from one function
(`compute_export_totals` in `export_totals.py`), enforcing one definition and one number:

- **Keys:** Every `md.comp.*` token key across the 37 per-family files; keys outside `md.comp.*` are ignored.
- **Canonical owner & deduplication:** Each unique `md.comp.*` key is owned and counted once by one
  canonical family. When a key appears on multiple family pages (for example, the 202 `md.comp.button.*`
  keys listed on both `buttons` and `split-button`), the family whose stem matches the key's
  `md.comp.<component>` prefix owns and counts it (`buttons`), falling back to the first family
  alphabetically. If any family page measured the key (`match`, `differs`, `drift-candidate`), that
  measured status wins globally. Secondary families keep all their rows in `tokens` for component-page
  display, mark shared rows with `"shared": true, "owner": "<owner>"`, and exclude them from their own
  `counts` (recording `sharedKeys`).
- **Denominator & exclusions:** Keys whose deduplicated material status is `not-applicable` or
  `no-value` sit outside `denominator` and are reported separately (`excludedNotApplicable`,
  `excludedNoValue`).

`denominator = measured + notYetMeasured + notMeasurable + notImplemented + acceptedDeviation`

For every bucket (`match`, `candidate`, `differs`, `parity`, `notYetMeasured`, `notMeasurable`, `notImplemented`,
`acceptedDeviation`, `measured`, `denominator`, `excludedNotApplicable`, `excludedNoValue`),
`sum(family.counts[bucket]) == totals.json.totals[bucket]`, verified at export time by
`verify_export_agreement`.

`totals.json` carries top-level `material` (`commit`, and `branch` when known from
`M3_MATERIAL_BRANCH` or a named `M3_MATRIX_REF`; omitted on a detached `HEAD` or bare SHA),
`generatedAt` (ISO-8601 UTC, shared with `head.json` and overridable with
`M3_EXPORT_GENERATED_AT`), `totals` (global material counts), `compose` (Compose
Material 3 counts over the exact same `totals.denominator`, plus optional `version` and `date` from
`conformance/reference.json`), and `families` (per-family `counts` map). An unbound token whose
committed M3 catalogue value is `null` yields `no-value` (outside `denominator`); a bound token whose
committed catalogue value is `null` stays `measured` (in `denominator`) only when its matrix row cites
an `m3.material.io` specification page value and read date. Tokens with non-null catalogue values
(including resolved typescale references and palette references) remain in `denominator`.
