# Matrix storage and verification

[The index](matrix/index.json) lists component IDs in publication order and holds the publication metadata. Each component file contains its ordered rows only. The index changes for a new component, a removal or a publication metadata update. A measurement update for an existing component changes its own file. Input hashes and measurement digests are computed when the matrix is checked and are never written to the records.

`bun run conformance --matrix --export` checks the matrix structure and composes the indexed records into the published schema 1 JSON. It computes the whole-source hash and the aggregate measurement digest from the checkout and the ordered records. The browser comparison artifact includes this JSON as `conformance-matrix.json` and the derived token coverage as `conformance-coverage.json`. Release tags carry the inputs for both reports.

## What the check proves

The input digest covers the component's source paths and bytes, its source dependencies, its fixture and effective row bindings, and the specification and override entries for those rows. Dependency selection follows component source imports, Sass imports, stylesheet manifest dependencies and selectors that reference another component. The hash includes shared source, unclassified source, build inputs, measurement helpers and the pinned references. Every regular source file contributes to at least one record.

`matrix:check` computes the input hashes at the merge base and at the head, in a temporary checkout of the base, and compares them. It measures the union of the records whose files differ from the base, the components whose computed input hashes differ, and every component when the index content differs, the base cannot be read, or the comparison's own code changed. The comparison's own code is `matrix-inputs.ts`, `matrix-hash.ts`, `matrix-changes.ts`, `overrides.ts` and `resolver-rule-path.ts`. It compares the measured rows with the committed rows. A row edited by hand is caught by measuring it because its file differs from the base. Nothing derived from the inputs is committed, so two pull requests that change shared state no longer collide on record hashes. The generator still checks the distribution's whole-source stamp and the input digests before and after the readings.

`matrix:provenance` checks the component roster against the index, the row IDs against the fixture bindings, the rows lost since the last release tag and the fields of `conformance/reference.json`. Deliberate removals still require the release removal list. It does not compare input hashes; `matrix:check` does.

## Pull requests and the nightly run

Build the proposed source, then regenerate the affected records with `bun run conformance --matrix --components=<id>,<id>`. The check lists the records whose inputs or files changed. The gate selector also picks `matrix:check` whenever the comparison names at least one component, so a change to a shared harness file outside `scripts/conformance/` still reaches the matrix check. Run `bun run matrix:check` with `MATRIX_BASE_SHA` set to the target base commit to reproduce the pull request check. CI checks the proposed merge, remeasures the selected records in Chromium and WebKit, verifies their references, and runs each selected component's plants. An index change, an unreadable base or a change to the comparison's own code runs the full matrix. Coverage is derived in CI and attaches to the run, so component branches have independent measurement files.

Two pull requests that are each green and move a value only together are caught by the nightly or the release CI. The scheduled workflow pins a single revision of `next` for the build and checks. The nightly runs the full matrix check, verifies structure and references, runs all component plants, and writes two independent full generations to the analysis artifact. Both outputs must match each other and the publication byte for byte. The recorded files stay read-only during that run. Firefox and right-to-left checks remain separate evidence.

## Cutover proof

The migration reads the verified legacy matrix and requires the exact published bytes and row-ID set. The static PR job shows the result in **Matrix cutover preserves published bytes and row IDs**. The check compares the actual unsplit base commit with the proposed merge, fails on a missing base, and prints the row count and SHA-256 on success. A changed value with stable IDs and a changed ID are separate failure cases. Run `bun run conformance --matrix --verify-cutover BASE_SHA` to repeat the cutover check.

The merge regression makes two independent component changes in a temporary Git repository. The legacy layout conflicts on the shared matrix file. The split layout merges both changes and the scoped verifier selects only the component changed relative to the base.
