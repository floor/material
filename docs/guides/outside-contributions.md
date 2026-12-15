# Outside contributions

The [contribution guide](../../.github/CONTRIBUTING.md) explains how to open a pull request.
Maintainers handle every outside issue and pull request. Our triage charter calls for an
immediate response, same-day merges and review by maintainer agents from three different labs.
As the project owner put it on 12 December 2026, “if we wait a week, we have failed.”

## What to expect

1. You get an automatic acknowledgement when you open the contribution. A maintainer takes
   responsibility for follow-up, checks the report and reviews a pull request within one hour.
   Outside pull requests get the first available CI slots.
2. After review, the maintainers own the remaining work. We regenerate generated files,
   update fixtures, fix lint and correct mechanical binding mistakes within one hour of review.
   With [maintainer edits](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/allowing-changes-to-a-pull-request-branch-created-from-a-fork)
   enabled we add one commit on your branch, keep your commits and never force-push.
   If edits are unavailable, we offer a patch and agree how to apply it. Check the permissions
   on your fork before granting access to workflows.
   Maintainers push with a user account. Within two minutes of our first push, we verify
   that the PR is mergeable and CI has started on the new commit. We resolve any conflict
   or missing run immediately.
3. We ask you to decide only genuine design questions. The maintainer states the question,
   suggests an answer and follows up in the same thread.
4. Three independent labs approve the exact commit. A lab that authored a commit on the
   branch cannot count toward those three. We bring in another reviewer if needed.
   We verify green fork CI on that same commit before merging. A new push starts another review.
5. We aim to merge the day you open the pull request. When only mechanical work remains,
   the deadline is four hours from opening. If a design question or a failing check prevents
   a merge, we explain the blocker and the next step.

## Known trap when matrix hashes conflict

You never need to rebase to resolve a conflict in the conformance matrix’s provenance
hashes. These hashes record which inputs produced each measurement. A merge into
`next` can change them even when the measurements stay the same.

Maintainers combine approved pull requests in a merge train. We keep each signed
commit unchanged, regenerate the hashes with the project tool and check the measured
values against the reviewed changes. If values conflict, we stop and review them.
We run full CI on the combined result before merging into `next`.

[Track the work to prevent these conflicts in #1779](https://github.com/floor/material/issues/1779).

## Reading the queue

The pinned **Outside queue** lists each open outside pull request. The first line of a
maintainer review or comment can set a state, for example `State: maintainer-fixing`.

| Label | Next step |
| --- | --- |
| `outside/needs-review` | Review the new head. |
| `outside/maintainer-fixing` | A maintainer handles fixes, remaining reviews or CI. |
| `outside/waiting-on-author` | Answer the specific design question. |
| `outside/ready-to-merge` | A maintainer verifies the head and merges. |

A state command cannot waive review. Each approval must be a separate comment by the project
account, beginning with `Approve at <full commit SHA>` and ending with
`**Agent:** <model> · <role>`. The `three-lab-review` status checks the signatures,
commit authors and CI. A request for changes clears earlier approvals.

Every half hour we flag open pull requests older than four hours and those waiting more
than two hours without a new push. The extra `outside/overdue` label alerts maintainers
to follow up. A reminder or label edit does not restart the clock.
