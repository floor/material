"""Global md3.io export totals, deduplicated by token key across family pages.

A token legitimately appears on two family pages when both pages cite it; the
per-family files keep every entry, but the global totals — the gate-log line and
totals.json — count each token key once, in the numerator and the denominator
alike.
"""
import collections

MEASURED = ("match", "differs", "drift-candidate")

GATE_NAMES = {
    "match": "match",
    "drift-candidate": "candidate",
    "differs": "differs",
    "not-yet-measured": "notYetMeasured",
    "not-measurable": "notMeasurable",
    "not-implemented": "notImplemented",
    "not-applicable": "notApplicable",
    "accepted-deviation": "acceptedDeviation",
    "no-value": "noValue",
}


def entry_status(entry):
    return ((entry.get("implementations") or {}).get("material") or {}).get("status") or "no-value"


def global_totals(families):
    """Total (family, token-entry) pairs deduplicated by token key.

    A key listed on two family pages counts once in the denominator; it counts
    as measured once if any family page measured it.
    """
    status_of = {}
    for _family, entries in families:
        for entry in entries:
            key = entry.get("key")
            if not key:
                continue
            status = entry_status(entry)
            if key not in status_of:
                status_of[key] = status
            elif status in MEASURED and status_of[key] not in MEASURED:
                status_of[key] = status
    counts = collections.Counter(status_of.values())
    totals = {"denominator": len(status_of)}
    for status, name in GATE_NAMES.items():
        totals[name] = counts.get(status, 0)
    totals["measured"] = sum(totals[m] for m in ("match", "candidate", "differs"))
    return totals


def gate_line(totals):
    fields = {name: totals.get(name, 0) for name in GATE_NAMES.values()}
    fields["denominator"] = totals.get("denominator", 0)
    fields["measured"] = totals.get("measured", 0)
    return ("md3.io export totals (unique token keys): denominator {denominator}, measured {measured} "
            "(match {match}, candidate {candidate}, differs {differs}), notYetMeasured {notYetMeasured}, "
            "notMeasurable {notMeasurable}, notImplemented {notImplemented}, notApplicable {notApplicable}, "
            "acceptedDeviation {acceptedDeviation}").format(**fields)
