# Release timing in shadow

Run the ledger alongside the existing release checks. It appends facts to a
local SQLite file and prints timelines as JSON.

```sh
bun scripts/release/event-ledger.ts /path/to/ledger.sqlite batches.json 2026-12-24T04:40:00Z
```

Pass `-` for JSON on stdin or an empty array to read the existing ledger.
Keep the database on durable storage across runs. Use an explicit UTC
reporting time to reproduce the same report.

## Input from readers

Supply an array of batches such as this read-only PR observation.

```json
[
  {
    "release": { "repositoryId": 31100067, "sourcePr": 2202, "kind": "minor" },
    "events": [
      {
        "id": "pr/2202/open",
        "kind": "pull-opened",
        "pr": 2202,
        "at": "2026-12-23T19:44:18Z",
        "evidence": "https://github.com/floor/material/pull/2202"
      }
    ]
  }
]
```

Use the original fix PR for a patch and the train PR for a minor. The `pr`
on each fact identifies the actual PR that produced it. A rebuild, new
head, or replacement release PR uses the same timeline. Integration facts
carry the merge SHA. CI facts carry the exact head, run and attempt and can
identify the role as `source`, `train` or `release`. A later reconciliation
can supply a previously unknown role for the same attempt. The first
successful release attempt starts the green-to-publication measurement
across retries and replacement release PRs.

Supply a `deliveryId` for webhook deliveries. Omit it for facts recovered by
rereading PRs, completed run attempts, and registry observations. Use the
same event ID and contents in both paths. For example, identify a merge by
its PR and a run completion by its run and attempt. One transaction records
each batch. An ID with different facts rejects the batch. Feed recovered
facts at their original occurrence time, including facts older than the
last delivery.

The readers associate facts with the release and provide observed
timestamps. A `registry-published` fact carries the registry creation time.
A separate `registry-observed` fact can set `verified` after the reader
matches the expected version and integrity on the requested channel.
Historical PR opening and npm creation are separately reported
measurements. They leave the policy clock unknown when readiness is missing
or unfinished when verification is missing. The review report measures
actual starts from two eligible labs on the ready head. Use the same
`review` ID through candidate changes for the same scope. The readiness
time stays fixed while starts are matched to the current PR and head.
Report a head change as a `milestone` named `head-changed` with the new
head. Starts match again after readiness is recorded for the new head.
Eligibility comes from the producer.
