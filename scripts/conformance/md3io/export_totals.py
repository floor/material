"""Global md3.io export totals, deduplicated by token key across family pages.

A token legitimately appears on two family pages when both pages cite it; the
per-family files keep every entry, but the global totals — the gate-log line and
totals.json — count each unique md.comp.* token key once.

Denominator identity (per README):
  denominator = measured + notYetMeasured + notMeasurable + notImplemented + acceptedDeviation
Keys whose deduplicated status is not-applicable or no-value stay outside the
denominator and are reported separately.
"""
import collections

MEASURED = ("match", "differs", "drift-candidate")
EXCLUDED = ("not-applicable", "no-value")

DENOMINATOR_BUCKETS = {
    "match": "match",
    "drift-candidate": "candidate",
    "differs": "differs",
    "not-yet-measured": "notYetMeasured",
    "not-measurable": "notMeasurable",
    "not-implemented": "notImplemented",
    "accepted-deviation": "acceptedDeviation",
}


def is_token_key(key):
    return isinstance(key, str) and key.startswith("md.comp.")


def entry_status(entry):
    return ((entry.get("implementations") or {}).get("material") or {}).get("status") or "no-value"


def global_totals(families):
    """Aggregate (family, token-entries) pairs deduplicated by md.comp.* token key.

    A key listed on two family pages counts once; it counts as measured once if
    any family page measured it. Keys outside md.comp.* are ignored. Keys whose
    deduplicated status is not-applicable or no-value stay outside denominator
    and are reported separately as excludedNotApplicable and excludedNoValue.
    """
    status_of = {}
    for _family, entries in families:
        for entry in entries:
            key = entry.get("key")
            if not is_token_key(key):
                continue
            status = entry_status(entry)
            if key not in status_of:
                status_of[key] = status
            elif status in MEASURED and status_of[key] not in MEASURED:
                status_of[key] = status
    all_counts = collections.Counter(status_of.values())
    totals = {}
    for status, name in DENOMINATOR_BUCKETS.items():
        totals[name] = all_counts.get(status, 0)
    totals["measured"] = totals["match"] + totals["candidate"] + totals["differs"]
    totals["denominator"] = (
        totals["measured"]
        + totals["notYetMeasured"]
        + totals["notMeasurable"]
        + totals["notImplemented"]
        + totals["acceptedDeviation"]
    )
    totals["excludedNotApplicable"] = all_counts.get("not-applicable", 0)
    totals["excludedNoValue"] = all_counts.get("no-value", 0)
    return totals


def gate_line(totals):
    fields = {
        "denominator": totals.get("denominator", 0),
        "measured": totals.get("measured", 0),
        "match": totals.get("match", 0),
        "candidate": totals.get("candidate", 0),
        "differs": totals.get("differs", 0),
        "notYetMeasured": totals.get("notYetMeasured", 0),
        "notMeasurable": totals.get("notMeasurable", 0),
        "notImplemented": totals.get("notImplemented", 0),
        "acceptedDeviation": totals.get("acceptedDeviation", 0),
        "excludedNotApplicable": totals.get("excludedNotApplicable", 0),
        "excludedNoValue": totals.get("excludedNoValue", 0),
    }
    return (
        "md3.io export totals (unique token keys): denominator {denominator}, measured {measured} "
        "(match {match}, candidate {candidate}, differs {differs}), notYetMeasured {notYetMeasured}, "
        "notMeasurable {notMeasurable}, notImplemented {notImplemented}, acceptedDeviation {acceptedDeviation} "
        "(outside denominator: notApplicable {excludedNotApplicable}, noValue {excludedNoValue})"
    ).format(**fields)
