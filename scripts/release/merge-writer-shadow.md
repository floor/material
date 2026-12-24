# Merge writer sandbox rehearsal

Run `bun test test/scripts/merge-writer-shadow.test.ts` from the repository.
Each rehearsal creates its own bare Git repository under the temporary
directory. Its Git subprocesses receive a small environment and use that
repository explicitly. The simulated merge API updates the temporary target
with a compare-and-swap against the checked base. The existing merge gate
continues to control the real repository.

The rehearsal consumes the identity from a validated CI receipt and invokes
the independent verifier on the sealed receipt under the target queue.
The composition uses the protected plan, authenticated artifact inventory
and exact-head approvals. A pending or refused verifier result leaves the
sandbox target untouched. The integration replay used both upstream
implementations. One approval produced zero merge calls. Two approvals
and a lost response produced one merge call and a recovered result.
[CI receipt validator](https://github.com/floor/material/pull/2212) ·
[Independent verifier](https://github.com/floor/material/pull/2223)

The target queue serializes two pull requests and a concurrent base
advance. The writer checks ancestry, the reviewed head, the tested
checkout and tree, and the run attempt before calling the sandbox API.
For the history-only fixture, the inner merge has ordered parents
`(base, certified release tip)`. The outer merge has ordered parents
`(base, reviewed head)` and both trees equal the base tree.

When the simulated response is lost, the writer reads the sandbox
pull request record and verifies the resulting commit's parents and tree.
A repeated request recovers the same observed merge.
