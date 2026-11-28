# Working in material

Follow the [contributor guide](.github/CONTRIBUTING.md) for the local checks and release workflow. Run `bun run ts:check`, `bun run lint` and the tests for the change before pushing a branch.

## Payload pins

A change under `src/` moves the pinned hash of each file it builds to. After `bun run build`, run `bun run pins:update` and commit `scripts/fixtures/sass-config-baseline.json` with the change: it prints the pins it moved. The package job checks them; a first run that fails only to print a hash is a run wasted.

## Size reports

CI compares each pull request and push to `main` with the latest `v*` release tag reachable from its base. The package job reports the base-release size, the measured size and the delta for every row. Its growth thresholds are 2,048 B for the compressed tarball and 1,024 B for a component's gzip measurement. Only the owner changes the thresholds in `scripts/budgets.ts`.

When a row grows by more than its threshold, include a line beginning `Size:` in the PR body that explains the growth. The delta is cumulative since the release, so explain when earlier merged changes account for the increase.

Keep the size tables in `README.md`, `npm-readme.md` and `SIZES.md` for release updates. Release CI generates them in the `package-sizes` artifact. The release report records the total packed size and its change since the previous release. Per-component stylesheet fixtures still record exact content and are updated with the source change that moves them. The four combined stylesheet pins are checked nightly and before publishing.

## CI tiers

Every pull request runs the full matrix unless the repository variable `CI_FAST_TIER` is `1`. With it, a pull request into `main` runs the fast tier: types, lint, the whole unit suite, the build and the package checks, and only the browser checks of the components its diff touches and of the components built on them. `scripts/ci-checks.ts` holds the browser matrix and the rules; the `changes` job prints what it selected and why. The full matrix, comparators included, then runs in the merge queue, on a push to `main`, nightly, and on a pull request that carries the `full-ci` label.

- A change to shared code (`src/core`, the element base, shared styles, the build, `package.json`, the lockfile, the workflow), to a component with no browser check of its own, to a component that one of those is built on, or to a path the rules do not know, runs the full matrix on the pull request too.
- The components built on a changed one are read from the source: the imports between folders of `src/components`, and between the stylesheets of `src/styles/components`.
- A new component folder under `src/components` must be placed in `scripts/ci-checks.ts`: tagged on at least one check in `COVERS`, or listed in `NO_CHECK_OF_ITS_OWN`. `test/build/ci-checks.test.ts` fails otherwise.
- A new browser check goes into one group of `GROUPS` and into the command list of `test/build/ci-commands.test.ts`.
- A pull request into any other branch runs the full matrix: only `main` has a merge queue to run it before a merge.
- The `full-ci` label forces every job, for a change to documents alone too. It starts no run by itself. It takes effect at the pull request's next run: a push, or an edit of its title or description.
- `ci-ok` fails when a job the run was meant to run was skipped.
