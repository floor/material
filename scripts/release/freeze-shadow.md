# Release freeze in shadow

The CLI reads local JSON and Git objects and prints a policy assessment.
Use one sealed file for each release candidate and keep it with the
candidate's receipts. Inspect PR observations and replay receiving-tree
generation with the same seal.

```sh
bun scripts/release/freeze-shadow-cli.ts seal candidate.json > seal.json
bun scripts/release/freeze-shadow-cli.ts inspect seal.json observation.json
bun scripts/release/freeze-shadow-cli.ts replay seal.json replay.json
```

## Seal and metadata

Use the candidate's repository ID, base and head branch names and their full
commit IDs. Supply the source PR numbers, stable tag and commit, release
version, intended registry channel, title, and exact body. The seal records
the body digest and its Size line. The `generated` section holds the Git
tree before receiving-tree generation, the sealed output tree, and the
allowed generated paths. The seal uses the receiving-tree resolver's path
classifier and accepts its matrix index and reference receipts.

After the PR opens, give the inspector the live repository ID, PR number,
base, head, branch names, title and body. Include the current run's ID,
attempt, PR number, base and head when a run is available. The assessment
preserves the run identity for a metadata-only edit on that exact PR and
reports the sealed fields needing restoration. A base, head, or branch
change requests a fresh candidate. A matching observation clears the
metadata issue in the report.

In the 3.22.1 release, an edit replaced a run on the same head. The replay
test preserves the earlier attempt and proposes the original metadata.
[Release PR](https://github.com/floor/material/pull/2088) · [Cancelled run](https://github.com/floor/material/actions/runs/51405942977)

## Generated replay

In the candidate repository, supply the two receiving-tree regeneration
records as `first` and `second`. Each includes a full `inputTree` and
resulting `tree`, plus `paths` and `measuredChanges` from the receiving
generator. Supply the candidate's base and head once at the top level.
The first pass starts at the sealed receiving tree and ends at the sealed
output. The second starts at that output. The audit derives the actual
path and matrix-row changes from Git, compares the receipt, and requires
an empty second pass. Every generated entry present in the input or output
trees must be a regular, non-executable Git blob in mode `100644`. A refusal lists the paths and measured rows that
drifted. [Receiving-tree resolver and receipt format](https://github.com/floor/material/pull/2183)

The `inspect` and `replay` outcomes are JSON observations. Existing
release jobs control policy and execute actions.
