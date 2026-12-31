# Independent verifier in shadow

The verifier returns a local decision from protected observations. The
existing merge gate still owns merge decisions.

The caller supplies the protected workflow's own repository, main ref,
revision and policy. It supplies the current branch tip, the exact PR
comparison and the checkout and tree proved from Git. The plan, allowed
producer and author labs come from the trusted planner and author proof.
The protected comparison supplies the expected review scope. Reviews come from the authenticated relay. The artifact inventory comes
from the supervisor, separately from the received bytes. Its digest covers
the JSON bytes passed to the verifier. These facts are inputs from the
protected caller. Candidate code provides neither the facts nor the receipt
validator.

The verifier checks reader and policy compatibility before parsing the
receipt. It checks the artifact ID, producer and digest, then binds the
receipt to the repository, PR, base, head, checkout, tree, plan, run and
attempt. The complete embedded plan, including the planned checks, must
match the plan supplied by the protected caller. The verifier compares
case-folded reviewer identities and uses the release router's shared lab
resolver before counting distinct non-author labs. It checks the exact
head and scope and requires a nonnegative integer relay sequence. The returned decision carries the
repository, pull request, base, head, checkout, tree, review scope, plan
digest and observed run attempt. It reports refusals ahead of missing
evidence. [CI receipt validator](https://github.com/floor/material/pull/2212)

## Shadow comparison

The four snapshots below were read on 24 December 2026 at base
`eae08a26aabe2fbc1d579217d1d7cee903ea9a19`. Their GitHub test merges had
the ordered parents `(base, head)`. The current gate column comes from
the `merge-evidence` status on that exact head. The replay used the
observed checkout and Git tree. Each shadow result awaited a v2
supervisor receipt and authenticated relay approvals.

| PR | Head | Tested tree | Current gate | Shadow |
| --- | --- | --- | --- | --- |
| #2089 | `e15f41d96` | `ca20e79d8` | Success | Pending |
| #2050 | `fe05cab15` | `ec357d12a` | Success | Pending |
| #2059 | `c35d65d46` | `d69753842` | Success | Pending |
| #2213 | `6dc5a67a1` | `c5fd6766e` | Pending one core-lane sign | Pending |

[2089 gate](https://github.com/floor/material/actions/runs/51521399532) ·
[2050 gate](https://github.com/floor/material/actions/runs/51517073865) ·
[2059 gate](https://github.com/floor/material/actions/runs/51525123780) ·
[2213 gate](https://github.com/floor/material/actions/runs/51540717027)
