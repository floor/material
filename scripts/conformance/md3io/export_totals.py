"""Global md3.io export totals, deduplicated by token key across family pages.

A token legitimately appears on two family pages when both pages cite it; the
per-family files keep every entry, but the global totals — the gate-log line and
totals.json — count each token key once. Only md.comp.* token ids count; any
other key is ignored. The denominator keeps the previous exclusions: keys whose
deduplicated status is not-applicable stay out, so every bucket printed in the
gate line sums to the denominator.
"""
import collections

MEASURED = ("match", "differs", "drift-candidate")
EXCLUDED = ("not-applicable",)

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


def is_token_key(key):
    return isinstance(key, str) and key.startswith("md.comp.")


def entry_status(entry):
    return ((entry.get("implementations") or {}).get("material") or {}).get("status") or "no-value"


def global_totals(families):
    """Total (family, token-entry) pairs deduplicated by token key.

    A key listed on two family pages counts once in the denominator; it counts
    as measured once if any family page measured it. Keys outside md.comp.* are
    ignored; keys whose deduplicated status is not-applicable are excluded from
    the denominator, exactly as the per-family denominator excluded them.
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
    counted = {k: s for k, s in status_of.items() if s not in EXCLUDED}
    counts = collections.Counter(counted.values())
    totals = {"denominator": len(counted)}
    for status, name in GATE_NAMES.items():
        if status not in EXCLUDED:
            totals[name] = counts.get(status, 0)
    totals["measured"] = sum(totals[m] for m in ("match", "candidate", "differs"))
    totals["excludedNotApplicable"] = len(status_of) - len(counted)
    return totals


def gate_line(totals):
    fields = {name: totals.get(name, 0) for name in GATE_NAMES.values() if name != "notApplicable"}
    fields["denominator"] = totals.get("denominator", 0)
    fields["measured"] = totals.get("measured", 0)
    line = ("md3.io export totals (unique token keys): denominator {denominator}, measured {measured} "
            "(match {match}, candidate {candidate}, differs {differs}), notYetMeasured {notYetMeasured}, "
            "notMeasurable {notMeasurable}, notImplemented {notImplemented}, acceptedDeviation {acceptedDeviation}, "
            "noValue {noValue}").format(**fields)
    excluded = totals.get("excludedNotApplicable", 0)
    if excluded:
        line += " (excludes %d unique not-applicable keys)" % excluded
    return line
