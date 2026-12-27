"""Global and per-family md3.io export totals from one shared definition.

Definition (one source, one number):
- Keys: every `md.comp.*` token key across the 37 per-family files. Keys outside
  `md.comp.*` are ignored.
- Canonical owner & deduplication: every unique `md.comp.*` key is owned and
  counted once, by one canonical family. When a key appears on multiple family
  pages (e.g. `md.comp.button.*` on both `buttons` and `split-button`), the
  family whose stem matches the key's `md.comp.<component>` prefix owns it
  (falling back to the first family alphabetically). If any family page
  measured the key (`match`, `differs`, `drift-candidate`), that measured status
  wins globally.
- Denominator & exclusions: keys whose deduplicated material status is
  `not-applicable` or `no-value` sit outside `denominator` and are reported
  separately (`excludedNotApplicable`, `excludedNoValue`).
- Denominator identity (holds per family and globally):
    denominator = measured + notYetMeasured + notMeasurable + notImplemented + acceptedDeviation
    measured    = match + candidate + differs
- `parity` counts the subset of `measured` rows whose material implementation
  names `method: "parity"` (a select row verified by select-field-parity:check).
  It is a source count, not a separate denominator bucket.
- Sum identity (guaranteed by construction):
    totals[k] == sum(per_family[slug][k] for slug in per_family)
  for every bucket in COUNT_KEYS.
"""
import collections
import glob
import json
import os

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

COUNT_KEYS = (
    "match",
    "candidate",
    "differs",
    "parity",
    "notYetMeasured",
    "notMeasurable",
    "notImplemented",
    "acceptedDeviation",
    "measured",
    "denominator",
    "excludedNotApplicable",
    "excludedNoValue",
)

COMPOSE_STATUS_BUCKETS = {
    "match": "match",
    "measured": "match",
    "differs": "differs",
    "has-value": "declared",
    "drift-candidate": "candidate",
    "has-value-different": "candidate",
    "not-yet-measured": "notYetMeasured",
    "measured-planned": "notYetMeasured",
    "not-measurable": "notMeasurable",
    "not-implemented": "notImplemented",
    "accepted-deviation": "acceptedDeviation",
    "not-applicable": "notApplicable",
    "no-value": "noValue",
}

COMPOSE_BUCKET_NAMES = (
    "match",
    "differs",
    "declared",
    "candidate",
    "notYetMeasured",
    "notMeasurable",
    "notImplemented",
    "acceptedDeviation",
    "notApplicable",
    "noValue",
)


def is_token_key(key):
    return isinstance(key, str) and key.startswith("md.comp.")


def entry_status(entry, impl="material"):
    return ((entry.get("implementations") or {}).get(impl) or {}).get("status") or "no-value"


def entry_method(entry, impl="material"):
    return ((entry.get("implementations") or {}).get(impl) or {}).get("method") or ""


def _stem_matches(family_slug, key):
    """True when the key's `md.comp.<part>` segment matches `family_slug` (plural-insensitive)."""
    parts = key.split(".")
    if len(parts) < 3:
        return False
    comp = parts[2]
    return family_slug == comp or family_slug == f"{comp}s" or f"{family_slug}s" == comp


def _choose_owner(key, candidate_families):
    unique_fams = sorted(set(candidate_families))
    if len(unique_fams) == 1:
        return unique_fams[0]
    for fam in unique_fams:
        if _stem_matches(fam, key):
            return fam
    return unique_fams[0]


def _bucket_counts(statuses, parity=0):
    counts = collections.Counter(statuses)
    out = {name: counts.get(status, 0) for status, name in DENOMINATOR_BUCKETS.items()}
    out["measured"] = out["match"] + out["candidate"] + out["differs"]
    out["parity"] = parity
    out["denominator"] = (
        out["measured"]
        + out["notYetMeasured"]
        + out["notMeasurable"]
        + out["notImplemented"]
        + out["acceptedDeviation"]
    )
    out["excludedNotApplicable"] = counts.get("not-applicable", 0)
    out["excludedNoValue"] = counts.get("no-value", 0)
    return out


def compute_export_totals(families, compose_version=None, compose_date=None):
    """Compute canonical key ownership, per-family counts, global material totals,
    and Compose totals from one shared pass over `(family_slug, entries)` pairs.

    Returns a dict with:
    - `owners`: `{key: owning_family_slug}`
    - `families`: `{family_slug: counts_dict}` (sum across families == `totals`)
    - `sharedKeys`: `{family_slug: int}` (entries in that family owned elsewhere)
    - `totals`: global deduplicated material counts (derived by summing `families`)
    - `compose`: Compose Material 3 counts over `totals["denominator"]`
    """
    family_order = [fam for fam, _ in families]
    key_rows = collections.defaultdict(list)
    for fam, entries in families:
        for entry in entries:
            key = entry.get("key")
            if not is_token_key(key):
                continue
            key_rows[key].append((
                fam,
                entry_status(entry, "material"),
                entry_method(entry, "material"),
                entry_status(entry, "compose"),
            ))

    owners = {}
    resolved_material = {}
    resolved_method = {}
    resolved_compose = {}
    for key, rows in key_rows.items():
        owners[key] = _choose_owner(key, [fam for fam, _, _, _ in rows])
        mat = rows[0][1]
        method = rows[0][2]
        for _, st, md, _ in rows[1:]:
            if st in MEASURED and mat not in MEASURED:
                mat = st
                method = md
        resolved_material[key] = mat
        resolved_method[key] = method
        comp = next((cst for _, _, _, cst in rows if cst not in EXCLUDED), rows[0][3])
        resolved_compose[key] = comp

    owned_statuses = {fam: [] for fam in family_order}
    owned_parity = {fam: 0 for fam in family_order}
    for key, owner in owners.items():
        owned_statuses.setdefault(owner, []).append(resolved_material[key])
        if resolved_material[key] in MEASURED and resolved_method.get(key) == "parity":
            owned_parity[owner] = owned_parity.get(owner, 0) + 1

    per_family = {
        fam: _bucket_counts(owned_statuses.get(fam, []), owned_parity.get(fam, 0))
        for fam in family_order
    }

    shared_keys = {}
    for fam, entries in families:
        shared_keys[fam] = sum(
            1
            for entry in entries
            if is_token_key(entry.get("key")) and owners.get(entry.get("key")) != fam
        )

    totals = {k: sum(per_family[fam][k] for fam in family_order) for k in COUNT_KEYS}

    applicable_keys = [k for k, st in resolved_material.items() if st not in EXCLUDED]
    comp_counts = collections.Counter(
        COMPOSE_STATUS_BUCKETS.get(resolved_compose[k], "noValue") for k in applicable_keys
    )
    compose = {}
    if isinstance(compose_version, str) and compose_version.strip():
        compose["version"] = compose_version.strip()
    if isinstance(compose_date, str) and compose_date.strip():
        compose["date"] = compose_date.strip()
    for name in COMPOSE_BUCKET_NAMES:
        compose[name] = comp_counts.get(name, 0)
    compose["valued"] = (
        compose["match"] + compose["differs"] + compose["declared"] + compose["candidate"]
    )
    compose["denominator"] = len(applicable_keys)

    return {
        "owners": owners,
        "families": per_family,
        "sharedKeys": shared_keys,
        "totals": totals,
        "compose": compose,
    }


def global_totals(families):
    """Aggregate (family, token-entries) pairs deduplicated by md.comp.* token key."""
    return compute_export_totals(families)["totals"]


def compose_totals(families, version=None, date=None):
    """Aggregate Compose Material 3 counts over the same applicable denominator as global_totals."""
    return compute_export_totals(families, compose_version=version, compose_date=date)["compose"]


def verify_export_agreement(export_dir):
    """Fail with ValueError if totals.json and the per-family files disagree."""
    totals_path = os.path.join(export_dir, "totals.json")
    with open(totals_path, encoding="utf-8") as f:
        totals_doc = json.load(f)
    totals = totals_doc.get("totals")
    if not isinstance(totals, dict):
        raise ValueError("totals.json missing totals object")
    families_in_totals = totals_doc.get("families")
    if not isinstance(families_in_totals, dict):
        raise ValueError("totals.json missing families map")

    family_paths = sorted(glob.glob(os.path.join(export_dir, "*-family.json")))
    if not family_paths:
        raise ValueError(f"no *-family.json files in {export_dir}")

    summed = {k: 0 for k in COUNT_KEYS}
    seen_slugs = set()
    for path in family_paths:
        slug = os.path.basename(path)[: -len("-family.json")]
        seen_slugs.add(slug)
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        counts = doc.get("counts")
        if not isinstance(counts, dict):
            raise ValueError(f"{slug}-family.json missing counts object")
        if families_in_totals.get(slug) != counts:
            raise ValueError(
                f"totals.json families[{slug!r}] disagrees with {slug}-family.json counts: "
                f"{families_in_totals.get(slug)} != {counts}"
            )
        if counts["measured"] != counts["match"] + counts["candidate"] + counts["differs"]:
            raise ValueError(f"{slug}-family.json fails measured identity")
        if counts["denominator"] != (
            counts["measured"]
            + counts["notYetMeasured"]
            + counts["notMeasurable"]
            + counts["notImplemented"]
            + counts["acceptedDeviation"]
        ):
            raise ValueError(f"{slug}-family.json fails denominator identity")
        if counts.get("parity", 0) > counts["measured"]:
            raise ValueError(f"{slug}-family.json parity exceeds measured")
        for k in COUNT_KEYS:
            summed[k] += counts.get(k, 0)

    if set(families_in_totals.keys()) != seen_slugs:
        raise ValueError(
            f"totals.json families keys mismatch: {sorted(families_in_totals.keys())} != {sorted(seen_slugs)}"
        )

    for k in COUNT_KEYS:
        if summed[k] != totals.get(k, 0):
            raise ValueError(
                f"totals.json totals.{k} ({totals.get(k)}) != sum of family counts ({summed[k]})"
            )
    if totals.get("parity", 0) > totals["measured"]:
        raise ValueError(f"totals.json parity ({totals.get('parity')}) exceeds measured ({totals['measured']})")

    compose = totals_doc.get("compose")
    if isinstance(compose, dict):
        if compose.get("denominator") != totals["denominator"]:
            raise ValueError(
                f"compose.denominator ({compose.get('denominator')}) != totals.denominator ({totals['denominator']})"
            )
        comp_sum = sum(compose.get(name, 0) for name in COMPOSE_BUCKET_NAMES)
        if comp_sum != compose["denominator"]:
            raise ValueError(
                f"compose buckets sum ({comp_sum}) != compose.denominator ({compose['denominator']})"
            )
        comp_valued = compose["match"] + compose["differs"] + compose["declared"] + compose["candidate"]
        if compose.get("valued") != comp_valued:
            raise ValueError(f"compose.valued ({compose.get('valued')}) != {comp_valued}")

    return totals_doc


def gate_line(totals):
    fields = {k: totals.get(k, 0) for k in COUNT_KEYS}
    return (
        "md3.io export totals (unique token keys): denominator {denominator}, measured {measured} "
        "(match {match}, candidate {candidate}, differs {differs}), notYetMeasured {notYetMeasured}, "
        "notMeasurable {notMeasurable}, notImplemented {notImplemented}, acceptedDeviation {acceptedDeviation} "
        "(outside denominator: notApplicable {excludedNotApplicable}, noValue {excludedNoValue}), "
        "parity {parity}"
    ).format(**fields)
