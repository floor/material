# Matrix storage and verification

[The index](matrix/index.json) lists component IDs in publication order and holds the publication metadata. Each component file contains its ordered rows and two SHA-256 digests. The index changes for a new component, a removal or a publication metadata update. A measurement update for an existing component changes its own file.

`bun run conformance --matrix --export` checks provenance and composes the indexed records into the published schema 1 JSON. It computes the whole-source hash and the aggregate measurement digest from the checkout and the ordered records. The browser comparison artifact includes this JSON as `conformance-matrix.json` and the derived token coverage as `conformance-coverage.json`. Release tags carry the inputs for both reports.

## What each record proves

The input digest covers the component's source paths and bytes, its source dependencies, its fixture and effective row bindings, and the specification and override entries for those rows. Dependency selection follows component source imports, Sass imports, stylesheet manifest dependencies and selectors that reference another component. The hash includes shared source, unclassified source, build inputs, measurement helpers and the pinned references. Every regular source file contributes to at least one record. Shared changes require every dependent record to be refreshed.

The measurement digest binds the component ID, name and ordered rows to that input digest. Canonical JSON sorts object keys and preserves array order. The generator checks the distribution's whole-source stamp and the selected input digests before and after the readings. The global guard verifies every record, the index roster, the reference record and the IDs present at the previous release. Deliberate removals still require the release removal list.

## Pull requests and the nightly run

Build the proposed source, then regenerate the affected records with `bun run conformance --matrix --components=<id>,<id>`. The guard lists records whose inputs have changed. Run `bun run matrix:check` with `MATRIX_BASE_SHA` set to the target base commit to reproduce the pull request check. CI checks the proposed merge, remeasures the changed records in Chromium and WebKit, verifies their references, and runs each selected component's plants. An index change runs the full matrix. Coverage is derived in CI and attaches to the run, so component branches have independent measurement files.

The scheduled workflow pins a single revision of `next` for the build and checks. The nightly verifies global provenance and references, runs all component plants, and writes two independent full generations to the analysis artifact. Both outputs must match each other and the publication byte for byte. The recorded files stay read-only during that run. Firefox and right-to-left checks remain separate evidence.

## Cutover proof

The migration reads the verified legacy matrix and requires the exact published bytes and row-ID set. The static PR job shows the result in **Matrix cutover preserves published bytes and row IDs**. The check compares the actual unsplit base commit with the proposed merge, fails on a missing base, and prints the row count and SHA-256 on success. A changed value with stable IDs and a changed ID are separate failure cases. Run `bun run conformance --matrix --verify-cutover BASE_SHA` to repeat the cutover check.

The merge regression makes two independent component changes in a temporary Git repository. The legacy layout conflicts on the shared matrix file. The split layout merges both changes and the scoped verifier selects only the component changed relative to the base.
