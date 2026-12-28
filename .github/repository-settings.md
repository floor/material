# Repository settings

[repository-settings.json](repository-settings.json) defines the GitHub merge options and fork workflow approval policy. Changes apply when the file reaches `main`. The **Repository settings** workflow also applies them when manually run on `main`. Its daily run reports drift as a failed check and only reads the settings.

A repository administrator provisions the `settings` environment with **Selected branches and tags**, a branch rule for `main` only, and the environment secret `SETTINGS_TOKEN`. Use a fine-grained credential scoped to this repository with **Administration: write**. The workflow reads public `main` without credentials and exposes the environment secret only to its reconciliation step. A missing or blank secret fails every workflow run. To validate and print the desired settings locally without API access, run `node --experimental-strip-types scripts/repository-settings.ts --dry-run`.

The four merge options are available to authenticated repository readers through the GitHub GraphQL fields `mergeCommitAllowed`, `squashMergeAllowed`, `rebaseMergeAllowed` and `autoMergeAllowed`. The unauthenticated REST repository response omits those fields. Reading the fork workflow contributor approval policy with a fine-grained credential requires **Administration: read**. [Repository GraphQL fields](https://docs.github.com/en/graphql/reference/repos#repository) · [Fork approval REST permissions](https://docs.github.com/en/rest/actions/permissions#get-fork-pr-contributor-approval-permissions-for-a-repository)

The apply run writes only changed settings and reports success after checking the resulting values. If an API request fails midway, a new run reads the current values and applies any remaining difference.
