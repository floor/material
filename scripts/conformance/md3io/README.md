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

`export-families.py` also writes `totals.json` next to the family files and prints the gate-log
totals line. Those global totals count unique token keys: a token cited by two family pages is
counted once in the denominator and once in the numerator (measured if any page measured it).
The per-family files keep every entry — a token legitimately shows on two pages.
