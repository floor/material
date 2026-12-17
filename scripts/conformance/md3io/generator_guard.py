"""Token classification for the md3.io exporter, with a hard failure rule.

A component whose token generator fails must fail the export, never be quietly
turned into not-yet-measured: the sums would still add up, so no reconcile
check can catch it. classify() raises SystemExit(3) naming the component on
the first failure, so export-families.py writes no partial family set and the
live swap keeps the last good copy.
"""


def classify(ids, run):
    cls = {}
    for cid in ids:
        try:
            g = run(cid)
        except Exception as e:  # noqa: BLE001 - the failure is reported, then fatal
            import sys

            print("token_classes: token-generator failed for %s: %s" % (cid, e), file=sys.stderr)
            raise SystemExit(3)
        for m in g.get("manual") or []:
            cls[m["token"]] = {"state": "not-yet-measured", "reason": m.get("reason") or ""}
        for m in g.get("notMeasurable") or []:
            entry = {"state": "not-measurable", "reason": m.get("reason") or ""}
            if m.get("declared"):
                entry["declared"] = True
            cls[m["token"]] = entry
        for m in g.get("superseded") or []:
            cls[m["token"]] = {"state": "not-applicable", "reason": m.get("reason") or "not applicable (superseded)"}
        for m in g.get("noValue") or []:
            cls[m["token"]] = {"state": "no-value", "reason": m.get("reason") or "no resolved M3 value"}
        for r in g.get("rows") or []:
            if r.get("m3Token"):
                cls.setdefault(r["m3Token"], {"state": "measured-planned", "reason": "", "cid": cid, "key": r.get("key")})
    return cls


def generator_failure(component, fault):
    """Raise where the fault injection names this component (test-only)."""
    if fault and (fault == "*" or fault == component):
        raise RuntimeError("injected generator failure")
