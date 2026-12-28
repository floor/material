import collections, datetime, hashlib, json, os, re, subprocess, sys

WT = os.environ.get("M3_MATRIX_WORKTREE") or os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
REPO = WT
OUT = os.environ.get("M3_EXPORT_OUT", "/tmp/md3io-6b-dry2")
REF = os.environ.get("M3_MATRIX_REF", "origin/next")

sys.path.insert(0, os.path.join(WT, "scripts/conformance/md3io"))
from generator_guard import classify, generator_failure  # noqa: E402
from export_totals import (  # noqa: E402
    compute_export_totals,
    gate_line,
    verify_export_agreement,
)


def fail(msg, code=2):
    print(f"export-families: {msg}", file=sys.stderr)
    raise SystemExit(code)


def norm(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def read_json(rel_path, expected_sha256=None):
    full = os.path.join(WT, rel_path)
    if not os.path.isfile(full):
        fail(f"missing required committed input: {rel_path}")
    raw = open(full, "rb").read()
    if expected_sha256:
        actual = hashlib.sha256(raw).hexdigest()
        if actual != expected_sha256:
            fail(f"sha256 mismatch for {rel_path}: expected {expected_sha256}, got {actual}")
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception as e:
        fail(f"invalid JSON in {rel_path}: {e}")


# Required committed inputs — all verified inside the repository; missing inputs fail loudly.
PINS = read_json("conformance/reference-pins.json")
M3_PIN = (PINS.get("pins") or {}).get("m3AllComponents")
if not M3_PIN or not M3_PIN.get("file") or not M3_PIN.get("sha256"):
    fail("conformance/reference-pins.json is missing pins.m3AllComponents (file and sha256)")
CATALOGUE = read_json(M3_PIN["file"], expected_sha256=M3_PIN["sha256"])
FLUTTER_PIN = (PINS.get("pins") or {}).get("flutter")
if not FLUTTER_PIN or not FLUTTER_PIN.get("file") or not FLUTTER_PIN.get("sha256"):
    fail("conformance/reference-pins.json is missing pins.flutter (file and sha256)")
FLUTTER_DOC = read_json(FLUTTER_PIN["file"], expected_sha256=FLUTTER_PIN["sha256"])
COMPOSE_DOC = read_json("conformance/compose-tokens-1.5.0.json")
COMPOSE = COMPOSE_DOC.get("files")
if not isinstance(COMPOSE, dict) or not COMPOSE:
    fail("conformance/compose-tokens-1.5.0.json has no files")

rev_proc = subprocess.run(["git", "-C", REPO, "rev-parse", "--verify", REF], capture_output=True, text=True)
if rev_proc.returncode != 0 or not rev_proc.stdout.strip():
    fail(f"invalid M3_MATRIX_REF {REF!r}: {(rev_proc.stderr or '').strip()}")
REF_SHA = rev_proc.stdout.strip()


def resolve_branch(repo, ref):
    """Return a branch name for material.branch, or None when ref is detached HEAD or a bare SHA."""
    if ref == "HEAD":
        p = subprocess.run(["git", "-C", repo, "rev-parse", "--abbrev-ref", "HEAD"], capture_output=True, text=True)
        name = p.stdout.strip() if p.returncode == 0 else ""
        return name if name and name != "HEAD" else None
    if ref.startswith("refs/heads/"):
        return ref[len("refs/heads/"):] or None
    if ref.startswith("refs/remotes/"):
        parts = ref[len("refs/remotes/"):].split("/", 1)
        return (parts[1] if len(parts) == 2 else parts[0]) or None
    if ref.startswith("origin/"):
        return ref[len("origin/"):] or None
    if re.fullmatch(r"[0-9a-fA-F]{7,40}", ref):
        return None
    return ref or None


# The publisher may pass M3_MATERIAL_BRANCH so totals.json carries the same branch as head.json,
# even on a detached checkout; when unknown, branch is omitted rather than stamping "HEAD".
REF_BRANCH = (os.environ.get("M3_MATERIAL_BRANCH") or "").strip() or resolve_branch(REPO, REF)


def token_classes():
    """Three states must stay apart: measured rows, not-yet-measured (manual), not-measurable.
    A component whose generator fails fails the whole export: a quiet not-yet-measured would
    still reconcile, so the sums cannot catch it."""
    try:
        ids = subprocess.run(
            ["bun", "scripts/conformance/token-generator.ts", "--list"],
            cwd=WT, capture_output=True, text=True, check=True,
        ).stdout.split()
    except Exception as e:
        fail(f"token_classes: generator unavailable: {e}", code=3)
    fault = os.environ.get("M3_EXPORT_FAULT", "")
    # One generator process classifies every component: spawning bun per
    # component dominated the export's runtime. Per-component failures are
    # reported in the batch payload and re-raised by run() exactly as before.
    batch = (
        'import { generateComponentRows } from "./scripts/conformance/token-generator.ts";'
        "const ids = " + json.dumps(ids) + ";"
        "const out = [];"
        "for (const cid of ids) {"
        "  try { out.push({ cid, ok: true, data: generateComponentRows(cid) }); }"
        "  catch (e) { out.push({ cid, ok: false, error: String((e && e.message) || e) }); }"
        "}"
        "console.log(JSON.stringify(out));"
    )
    try:
        done = subprocess.run(["bun", "-e", batch], cwd=WT, capture_output=True, text=True, check=True)
        results = {r["cid"]: r for r in json.loads(done.stdout)}
    except Exception as e:
        fail(f"token_classes: generator unavailable: {e}", code=3)

    def run(cid):
        generator_failure(cid, fault)
        r = results.get(cid)
        if r is None or not r.get("ok"):
            raise RuntimeError(((r or {}).get("error") or "missing generator result").strip().splitlines()[-1])
        return r["data"]

    return classify(ids, run)


TOKEN_CLASS = token_classes()


def resolver_classes():
    """The resolver's catalogue carries the not-implemented rows the generator does not: a token
    whose variant or API the library lacks, with the single issue that tracks it; the accepted
    deviations the ruling covers, which stay in the denominator and leave measured."""
    cls = {}
    script = (
        'import { resolveCatalogue } from "./scripts/conformance/reference-resolver";'
        "const rows = resolveCatalogue();"
        'console.log(JSON.stringify(rows.filter(r => r.state === "not-implemented" ||'
        ' r.state === "accepted-deviation" ||'
        ' (r.state === "not-applicable" && r.inDenominator === false))'
        ".map(r => ({ token: r.token, cataloguePage: r.cataloguePage, state: r.state, issue: r.issue, issueKey: r.issueKey,"
        " reasonCode: r.reasonCode, replacement: r.replacement, reason: r.reason }))));"
    )
    try:
        out = subprocess.run(["bun", "-e", script], cwd=WT, capture_output=True, text=True, check=True).stdout
        for r in json.loads(out):
            entry = {
                "issue": r.get("issue"),
                "issueKey": r.get("issueKey"),
                "state": r.get("state"),
                "reasonCode": r.get("reasonCode"),
                "replacement": r.get("replacement"),
                "reason": r.get("reason"),
            }
            if r.get("cataloguePage"):
                cls[(r["cataloguePage"], r["token"])] = entry
            else:
                cls[r["token"]] = entry
    except Exception as e:
        fail(f"resolver_classes: resolver unavailable: {e}", code=3)
    return cls


NOT_IMPLEMENTED = resolver_classes()

ls_proc = subprocess.run(
    ["git", "-C", REPO, "ls-tree", "--name-only", REF_SHA, "conformance/matrix/"],
    capture_output=True, text=True,
)
if ls_proc.returncode != 0:
    fail(f"failed to list conformance/matrix/ at {REF}: {ls_proc.stderr.strip()}")
mat_files = [f.split("/")[-1] for f in ls_proc.stdout.split() if f.endswith(".json") and "matrix/index" not in f]
if not mat_files:
    fail(f"no matrix records found under conformance/matrix/ at {REF}")

def _read_git_blobs(repo, oids):
    if not oids:
        return {}
    proc = subprocess.run(
        ["git", "-C", repo, "cat-file", "--batch"],
        input=("\n".join(oids) + "\n").encode("utf-8"),
        capture_output=True,
    )
    if proc.returncode != 0:
        fail(f"git cat-file --batch failed: {(proc.stderr or b'').decode('utf-8', 'replace').strip()}")
    buf = proc.stdout
    pos = 0
    out = {}
    for oid in oids:
        nl = buf.index(b"\n", pos)
        header = buf[pos:nl].decode("utf-8", "replace").split()
        pos = nl + 1
        if len(header) >= 2 and header[1] == "missing":
            out[oid] = None
            continue
        size = int(header[2])
        out[oid] = buf[pos:pos + size].decode("utf-8", "replace")
        pos += size + 1
    return out


MAT = {}
# One cat-file --batch reads every matrix record: a git show per file
# dominated the export's runtime.
_blob_oids = [f"{REF_SHA}:conformance/matrix/{f}" for f in mat_files]
_blobs = _read_git_blobs(REPO, _blob_oids)
for f, oid in zip(mat_files, _blob_oids):
    raw = _blobs.get(oid)
    if raw is None:
        fail(f"failed to read conformance/matrix/{f} at {REF}: missing blob {oid}")
    MAT[f] = json.loads(raw)


def _material_measurements(raw):
    """Extract {row_id: row['material']} from a component matrix record.

    Comparing this map across commits detects only real measurements: added or
    removed rows, or changes to a row's 'material' object (value, engines, etc.),
    ignoring provenance hash rebinds and non-measurement metadata such as spec.read.
    """
    if raw is None:
        return None
    try:
        doc = json.loads(raw)
    except Exception:
        return raw
    if not isinstance(doc, dict):
        return None
    props = (doc.get("component") or {}).get("properties")
    if not isinstance(props, list):
        return None
    out = {}
    for idx, prop in enumerate(props):
        if not isinstance(prop, dict):
            continue
        key = prop.get("id") if isinstance(prop.get("id"), str) else f"#{idx}"
        out[key] = prop.get("material")
    return out


def _is_iso_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        datetime.date.fromisoformat(value)
        return True
    except ValueError:
        return False


def _find_substantive_matrix_date(repo, ref_sha, paths, limit=None):
    cmd = [
        "git", "-C", repo, "log", "--no-merges", "--raw", "--root",
        "--no-abbrev", "--no-renames", "--format=COMMIT %H %cs",
    ]
    if limit is not None:
        cmd.extend(["-n", str(limit)])
    cmd.extend([ref_sha, "--", *paths])
    log_proc = subprocess.run(cmd, capture_output=True, text=True)
    if log_proc.returncode != 0:
        fail(f"failed to read matrix history at {ref_sha}: {(log_proc.stderr or '').strip()}")
    commits = []
    cur = None
    for line in log_proc.stdout.splitlines():
        if line.startswith("COMMIT "):
            parts = line.split()
            if len(parts) >= 3:
                cur = (parts[1], parts[2], [])
                commits.append(cur)
        elif line.startswith(":") and cur is not None:
            meta, _path = line.split("\t", 1)
            fields = meta.split()
            if len(fields) >= 4:
                cur[2].append((fields[2], fields[3]))
    zero = "0" * 40
    for _sha, date, entries in commits:
        if not entries or not _is_iso_date(date):
            continue
        oids = sorted({o for a, b in entries for o in (a, b) if o != zero})
        blobs = _read_git_blobs(repo, oids)
        for a, b in entries:
            if _material_measurements(blobs.get(a)) != _material_measurements(blobs.get(b)):
                return date
    return None


def resolve_material_measured_date(repo, ref_sha, files, records):
    """Return the YYYY-MM-DD date material was measured at ref_sha.

    Resolve per component record: if a record carries an explicit YYYY-MM-DD
    date (measured or provenance.measured), validate it as a real calendar date
    and use it; otherwise resolve from the newest non-merge commit that
    added/removed a row or changed a row's 'material' object in the unstamped
    records. Return the maximum across all records.
    """
    resolved = []
    unstamped_paths = []
    for fname in files:
        rec = records.get(fname)
        explicit = None
        if isinstance(rec, dict):
            for candidate in (rec.get("measured"), (rec.get("provenance") or {}).get("measured")):
                if candidate is None:
                    continue
                if not isinstance(candidate, str) or not _is_iso_date(candidate.strip()):
                    fail(f"invalid measured date in conformance/matrix/{fname}: {candidate!r}")
                explicit = candidate.strip()
                break
        if explicit is not None:
            resolved.append(explicit)
        else:
            unstamped_paths.append(f"conformance/matrix/{fname}")
    if unstamped_paths:
        date = _find_substantive_matrix_date(repo, ref_sha, unstamped_paths, limit=64)
        if date is None:
            date = _find_substantive_matrix_date(repo, ref_sha, unstamped_paths, limit=None)
        if not date:
            fail(f"failed to resolve material measurement date at {ref_sha}")
        resolved.append(date)
    if resolved:
        return max(resolved)
    fail(f"failed to resolve material measurement date at {ref_sha}")


MATERIAL_MEASURED_DATE = resolve_material_measured_date(REPO, REF_SHA, mat_files, MAT)

ROW_INDEX = {}
for _rec in MAT.values():
    for _p in ((_rec.get("component") or {}).get("properties") or []):
        if _p.get("id"):
            ROW_INDEX[_p["id"]] = _p

# A token can be measured in another component's record (a select token inside text-field.json,
# for one). The family-local lookup below stays first; this index lets a token read the rows any
# record carries, so a real measurement is not reported as not-yet-measured.
GLOBAL_ROWS = {}
for _rec in MAT.values():
    for _p in ((_rec.get("component") or {}).get("properties") or []):
        _toks = set()
        _sec = (_p.get("spec") or {}).get("section") or ""
        _m = re.search(r"(md\.[A-Za-z0-9_.\-]+)$", _sec)
        if _m:
            _toks.add(_m.group(1))
        _st = (_p.get("spec") or {}).get("token")
        if _st:
            _toks.add(_st)
        for _a in (_p.get("m3Tokens") or []):
            _toks.add(_a)
        for _t in _toks:
            GLOBAL_ROWS.setdefault(_t, []).append(_p)

MATRIX_ALIAS = {
    "floating-action-button": "fab",
    "icon-buttons": "icon-button",
    "segmented-buttons": "segmented-button",
    "button-groups": "button-group",
    "cards": "card",
    "toolbars": "toolbar",
    "app-bars": "app-bar",
    "bottom-sheets": "bottom-sheet",
    "side-sheets": "side-sheet",
    "date-pickers": "datepicker",
    "time-pickers": "timepicker",
    "progress-indicators": "progress",
    "radio-button": "radio",
    "text-fields": "text-field",
}


def matrix_for(slug):
    name = MATRIX_ALIAS.get(slug, slug)
    cands = [f for f in MAT if f[:-5] == name]
    if not cands:
        cands = [f for f in MAT if f[:-5] == name.rstrip("s")]
    if not cands:
        cands = [f for f in MAT if name.startswith(f[:-5]) or f[:-5].startswith(name)]
    if not cands:
        for f, d in MAT.items():
            for p in d.get("component", {}).get("properties", []):
                if slug.split("-")[0] in (p.get("spec", {}).get("url") or ""):
                    cands = [f]
                    break
            if cands:
                break
    return MAT[cands[0]] if cands else None


# Flutter tokens and pointer mapping from committed conformance/flutter-tokens-3.50.2.json
FL = {}
FL_MAP = {}
for _fn, _entries in (FLUTTER_DOC.get("files") or {}).items():
    for _k, _v in _entries.items():
        if _k != "version":
            FL.setdefault(_k, _v)
for _fk, _m in ((FLUTTER_DOC.get("mapping") or {}).get("tokens") or {}).items():
    for _tgt in (_m.get("targets") or []):
        FL_MAP.setdefault(
            _tgt,
            {"value": FL.get(_fk), "status": "has-value" if _m.get("verdict") == "equal" else "differs-from-M3"},
        )

_WORD = re.compile(r"[A-Z][a-z0-9]*|[A-Z]+(?![a-z])")
_MERGE = [
    ("Label", "Text"), ("State", "Layer"), ("Shadow", "Color"), ("Icon", "Label"),
    ("Between", "Space"), ("Leading", "Space"), ("Trailing", "Space"), ("Inner", "Corner"),
    ("Corner", "Size"), ("Close", "Button"), ("List", "Item"), ("Leading", "Button"),
    ("Trailing", "Button"), ("Leading", "Icon"), ("Trailing", "Icon"), ("Supporting", "Text"),
    ("Text", "Field"), ("Active", "Indicator"), ("Period", "Selector"), ("Time", "Selector"),
    ("Clock", "Dial"), ("Line", "Height"), ("Input", "Text"), ("Top", "Space"),
    ("Range", "Selection"), ("Icon", "Button"),
]


def to_suffix(nm):
    w = _WORD.findall(nm)
    out = []
    i = 0
    while i < len(w):
        if i + 2 < len(w) and (w[i], w[i + 1], w[i + 2]) == ("Icon", "Label", "Space"):
            out.append("icon-label-space"); i += 3; continue
        if i + 2 < len(w) and (w[i], w[i + 1], w[i + 2]) == ("Trailing", "Supporting", "Text"):
            out.append("trailing-supporting-text"); i += 3; continue
        if i + 2 < len(w) and (w[i], w[i + 1], w[i + 2]) == ("Icon", "Button", "Space"):
            out.append("icon-button-space"); i += 3; continue
        pair = next(((a, b) for a, b in _MERGE if a == w[i] and i + 1 < len(w) and b == w[i + 1]), None)
        if pair:
            out.append(w[i].lower() + "-" + w[i + 1].lower()); i += 2; continue
        out.append(w[i].lower()); i += 1
    s = ".".join(out)
    for a, b in [
        ("inner.hovered.corner.corner-size", "inner-corner.hovered.corner-size"),
        ("inner.pressed.corner.corner-size", "inner-corner.pressed.corner-size"),
        ("trailing.inner.selected.corner.corner-size.percent", "trailing-button.inner-corner.selected.corner-size"),
        ("trailing.icon.size", "trailing-button.icon.size"),
        ("outer.corner.corner-size.percent", "outer-corner.corner-size"),
    ]:
        s = s.replace(a, b)
    return s.replace(".label.", ".label-text.").replace(".corner-size.percent", ".corner-size")


def pascal(s):
    return "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_. ]", s) if w)


CORNER = {
    "CornerValueExtraSmall": "4dp",
    "CornerValueSmall": "8dp",
    "CornerValueMedium": "12dp",
    "CornerValueLarge": "16dp",
    "CornerValueExtraLarge": "28dp",
    "CornerFull": None,
}
STATE_ORDER = {"enabled": 0, "hovered": 1, "focused": 2, "pressed": 3, "disabled": 4}
SIZE_SET = {"xsmall", "small", "medium", "large", "xlarge"}


def palette():
    def hexc(v):
        m = re.match(r"Color\(red = (\d+), green = (\d+), blue = (\d+)", str(v))
        return "#%02X%02X%02X" % tuple(map(int, m.groups())) if m else None

    pal = {k: hexc(v.get("value")) for k, v in COMPOSE.get("PaletteTokens.kt", {}).items()}

    def scheme(nm):
        return {
            re.sub(r"[^a-z0-9]", "", k.lower()): pal.get(str(v.get("value")).split(".")[-1])
            for k, v in COMPOSE.get(nm, {}).items()
        }

    return scheme("ColorLightTokens.kt"), scheme("ColorDarkTokens.kt")


LIGHT, DARK = palette()

FILES = {
    "buttons": {"BaselineButtonTokens": "md.comp.button", "TonalButtonTokens": "md.comp.button.tonal", "FilledButtonTokens": "md.comp.filled-button", "ElevatedButtonTokens": "md.comp.elevated-button", "OutlinedButtonTokens": "md.comp.outlined-button", "TextButtonTokens": "md.comp.text-button", "FilledTonalButtonTokens": "md.comp.filled-tonal-button", "ButtonXSmallTokens": "md.comp.button.xsmall", "ButtonSmallTokens": "md.comp.button.small", "ButtonMediumTokens": "md.comp.button.medium", "ButtonLargeTokens": "md.comp.button.large", "ButtonXLargeTokens": "md.comp.button.xlarge"},
    "icon-buttons": {"IconButtonTokens": "md.comp.icon-button", "FilledIconButtonTokens": "md.comp.filled-icon-button", "FilledTonalIconButtonTokens": "md.comp.filled-tonal-icon-button", "OutlinedIconButtonTokens": None, "XSmallIconButtonTokens": "md.comp.icon-button.xsmall", "SmallIconButtonTokens": "md.comp.icon-button.small", "MediumIconButtonTokens": "md.comp.icon-button.medium", "LargeIconButtonTokens": "md.comp.icon-button.large", "XLargeIconButtonTokens": "md.comp.icon-button.xlarge"},
    "button-groups": {"ButtonGroupSmallTokens": "md.comp.button-group.standard.small", "ConnectedButtonGroupSmallTokens": "md.comp.button-group.connected.small"},
    "split-button": {"SplitButtonXSmallTokens": "md.comp.split-button.xsmall", "SplitButtonSmallTokens": "md.comp.split-button.small", "SplitButtonMediumTokens": "md.comp.split-button.medium", "SplitButtonLargeTokens": "md.comp.split-button.large", "SplitButtonXLargeTokens": "md.comp.split-button.xlarge"},
    "segmented-buttons": {"OutlinedSegmentedButtonTokens": "md.comp.outlined-segmented-button"},
    "floating-action-button": {"FabBaselineTokens": "md.comp.fab", "FabPrimaryContainerTokens": "md.comp.fab.primary-container", "FabSecondaryContainerTokens": "md.comp.fab.secondary-container", "FabSmallTokens": "md.comp.fab.small", "FabMediumTokens": "md.comp.fab.medium", "FabLargeTokens": "md.comp.fab.large"},
    "extended-fab": {"ExtendedFabPrimaryTokens": "md.comp.extended-fab.primary", "ExtendedFabSmallTokens": "md.comp.extended-fab.small", "ExtendedFabMediumTokens": "md.comp.extended-fab.medium", "ExtendedFabLargeTokens": "md.comp.extended-fab.large"},
    "fab-menu": {"FabMenuBaselineTokens": "md.comp.fab-menu"},
    "app-bars": {"AppBarTokens": "md.comp.app-bar", "AppBarSmallTokens": "md.comp.top-app-bar.small", "AppBarMediumTokens": "md.comp.top-app-bar.medium", "AppBarLargeTokens": "md.comp.top-app-bar.large", "AppBarMediumFlexibleTokens": "md.comp.app-bar.medium-flexible", "AppBarLargeFlexibleTokens": "md.comp.app-bar.large-flexible"},
    "badges": {"BadgeTokens": "md.comp.badge"},
    "bottom-sheets": {"SheetBottomTokens": "md.comp.sheet.bottom"},
    "cards": {"ElevatedCardTokens": "md.comp.elevated-card", "FilledCardTokens": "md.comp.filled-card", "OutlinedCardTokens": "md.comp.outlined-card"},
    "checkbox": {"CheckboxTokens": "md.comp.checkbox"},
    "chips": {"AssistChipTokens": "md.comp.assist-chip", "ChipsTokens": "md.comp.chips", "FilterChipTokens": "md.comp.filter-chip", "InputChipTokens": "md.comp.input-chip", "SuggestionChipTokens": "md.comp.suggestion-chip"},
    "date-pickers": {"DateInputModalTokens": "md.comp.date-input.modal", "DatePickerModalTokens": "md.comp.date-picker.modal"},
    "dialogs": {"DialogTokens": "md.comp.dialog"},
    "divider": {"DividerTokens": "md.comp.divider"},
    "lists": {"ListTokens": "md.comp.list", "ReorderListTokens": "md.comp.list.reorder", "RevealListTokens": "md.comp.list.reveal", "ExpandedListTokens": "md.comp.list.expand"},
    "loading-indicator": {"LoadingIndicatorTokens": "md.comp.loading-indicator"},
    "menus": {"MenuTokens": "md.comp.menu", "StandardMenuTokens": "md.comp.menus.standard", "VibrantMenuTokens": "md.comp.menus.vibrant", "SegmentedMenuTokens": None},
    "navigation-bar": {"NavigationBarTokens": "md.comp.navigation-bar", "NavigationBarHorizontalItemTokens": "md.comp.nav-bar.item.horizontal", "NavigationBarVerticalItemTokens": "md.comp.nav-bar.item.vertical"},
    "navigation-drawer": {"NavigationDrawerTokens": "md.comp.navigation-drawer"},
    "navigation-rail": {"NavigationRailBaselineItemTokens": "md.comp.nav-rail.item", "NavigationRailCollapsedTokens": "md.comp.nav-rail.collapsed", "NavigationRailColorTokens": "md.comp.nav-rail", "NavigationRailExpandedTokens": "md.comp.nav-rail.expanded", "NavigationRailHorizontalItemTokens": "md.comp.nav-rail.item.horizontal", "NavigationRailVerticalItemTokens": "md.comp.nav-rail.item.vertical"},
    "progress-indicators": {"CircularProgressIndicatorTokens": "md.comp.circular-progress-indicator", "LinearProgressIndicatorTokens": "md.comp.linear-progress-indicator", "ProgressIndicatorTokens": "md.comp.progress-indicator"},
    "radio-button": {"RadioButtonTokens": "md.comp.radio-button"},
    "search": {"SearchBarTokens": "md.comp.search-bar", "SearchViewTokens": "md.comp.search-view"},
    "sliders": {"SliderTokens": "md.comp.slider"},
    "snackbar": {"SnackbarTokens": "md.comp.snackbar"},
    "switch": {"SwitchTokens": "md.comp.switch"},
    "tabs": {"PrimaryNavigationTabTokens": "md.comp.primary-navigation-tab", "SecondaryNavigationTabTokens": "md.comp.secondary-navigation-tab"},
    "text-fields": {"FilledAutocompleteTokens": "md.comp.filled-autocomplete", "OutlinedAutocompleteTokens": "md.comp.outlined-autocomplete", "FilledTextFieldTokens": "md.comp.filled-text-field", "OutlinedTextFieldTokens": "md.comp.outlined-text-field"},
    "time-pickers": {"TimeInputTokens": "md.comp.time-input", "TimePickerTokens": "md.comp.time-picker"},
    "toolbars": {"DockedToolbarTokens": "md.comp.toolbar.docked", "FloatingToolbarTokens": "md.comp.toolbar.floating"},
    "tooltips": {"PlainTooltipTokens": "md.comp.plain-tooltip", "RichTooltipTokens": "md.comp.rich-tooltip"},
}

SEM = [
    (r"^button-group/button-height/(standard|connected)(?:/(?:round|square))?/(xs|s|m|l|xl)$", ["md.comp.button-group.{k}.{s5}.container.height"], ("k", "s")),
    (r"^button-group/pressed-corner/(xs|s|m|l|xl)$", ["md.comp.button-group.connected.{s5}.pressed.inner-corner.corner-size"], ("s",)),
    (r"^button-group/gap/connected$", ["md.comp.button-group.connected.%s.between-space" % z for z in ("xsmall", "small", "medium", "large", "xlarge")], ()),
    (r"^button-group/gap/standard$", ["md.comp.button-group.standard.small.between-space"], ()),
    (r"^button/container-height/tonal-baseline/rest$", ["md.comp.button.container.height"], ()),
    (r"^button/icon-size/(?:tonal-)?baseline/rest$", ["md.comp.button.icon.size"], ()),
    (r"^button/outline-width/outlined/(xs|s|m|l|xl)$", ["md.comp.button.{s5}.outlined.outline.width"], ("s",)),
    (r"^card/state-layer-opacity/(elevated|filled|outlined)/(dragged|hover)$", ["md.comp.{k}-card.{st}.state-layer.opacity"], ("k", "st")),
    (r"^checkbox/box-height/default$", ["md.comp.checkbox.container.height"], ()),
    (r"^checkbox/box-width/default$", ["md.comp.checkbox.container.width"], ()),
    (r"^chips/avatar-size/input$", ["md.comp.input-chip.with-avatar.avatar.size"], ()),
    (r"^chips/avatar-corner/input$", ["md.comp.input-chip.with-avatar.avatar.shape"], ()),
    (r"^chips/icon-size/assist$", ["md.comp.assist-chip.with-icon.icon.size"], ()),
    (r"^chips/leading-padding-avatar/input$", ["md.comp.chips.input.with-avatar.padding.leading"], ()),
    (r"^chips/leading-padding-with-icon/(assist|filter|suggestion)$", ["md.comp.chips.with-leading-icon.padding.leading"], ()),
    (r"^chips/leading-padding/filter$", ["md.comp.chips.filter.padding.leading"], ()),
    (r"^dialog/divider-height/basic$", ["md.comp.dialog.with-divider.divider.height"], ()),
    (r"^extended-fab/icon-label-gap/(large|medium)$", ["md.comp.extended-fab.{k}.icon-label-space"], ("k",)),
    (r"^list/divider-bottom-space/standard/rest$", ["md.comp.list.divider.bottom-space"], ()),
    (r"^list/leading-space/standard/rest$", ["md.comp.list.list-item.leading-space"], ()),
    (r"^list/label-left-padding$", ["md.comp.list.list-item.leading-space"], ()),
    (r"^list/trailing-space/three-line/rest$", ["md.comp.list.list-item.trailing-space"], ()),
    (r"^menu/divider-height/baseline/rest$", ["md.comp.menu.divider.height"], ()),
    (r"^menu/item-height/baseline/rest$", ["md.comp.menu.list-item.container.height"], ()),
    (r"^navigation-bar/container-height/vertical$", ["md.comp.navigation-bar.container.height"], ()),
    (r"^navigation-rail/item-height/expanded$", ["md.comp.nav-rail.item.container.height"], ()),
    (r"^search/trailing-icon/contained$", ["md.comp.search-bar.icon.size"], ()),
    (r"^snackbar/height/single-line$", ["md.comp.snackbar.with-single-line.container.height"], ()),
    (r"^snackbar/height/two-lines$", ["md.comp.snackbar.with-two-lines.container.height"], ()),
    (r"^text-field/height/filled$", ["md.comp.filled-text-field.container.height"], ()),
    (r"^tooltip/padding-horizontal/plain$", ["md.comp.plain-tooltip.padding.horizontal"], ()),
    (r"^tooltip/padding-vertical/plain$", ["md.comp.plain-tooltip.padding.vertical"], ()),
    (r"^tooltip/gap-trigger/plain/above$", ["md.comp.plain-tooltip.gap.trigger-tooltip"], ()),
    (r"^toolbar/container-elevation/floating-horizontal-no-fab/rest$", ["md.comp.toolbar.floating.container.elevation"], ()),
    (r"^app-bar/leading-icon-size/small$", ["md.comp.app-bar.small.icon.size"], ()),
    (r"^app-bar/leading-inset/small$", ["md.comp.app-bar.leading-space"], ()),
    (r"^top-app-bar/leading-space/small/rest$", ["md.comp.app-bar.leading-space"], ()),
    (r"^top-app-bar/trailing-space/small/rest$", ["md.comp.app-bar.trailing-space"], ()),
    (r"^split-button/gap/size-(xs|s|m|l|xl)$", ["md.comp.split-button.{s5}.between-space"], ("s",)),
    (r"^bottom-sheet/container-colour/modal$", ["md.comp.sheet.bottom.docked.container.color"], ()),
    (r"^bottom-sheet/container-elevation/modal$", ["md.comp.sheet.bottom.docked.modal.container.elevation"], ()),
    (r"^bottom-sheet/container-elevation/standard$", ["md.comp.sheet.bottom.docked.standard.container.elevation"], ()),
    (r"^bottom-sheet/corner/minimized-modal$", ["md.comp.sheet.bottom.docked.minimized.container.shape"], ()),
    (r"^bottom-sheet/corner/modal-partial$", ["md.comp.sheet.bottom.docked.container.shape"], ()),
    (r"^bottom-sheet/drag-handle-colour/modal$", ["md.comp.sheet.bottom.docked.drag-handle.color"], ()),
    (r"^bottom-sheet/drag-handle-height/modal$", ["md.comp.sheet.bottom.docked.drag-handle.height"], ()),
    (r"^bottom-sheet/drag-handle-width/modal$", ["md.comp.sheet.bottom.docked.drag-handle.width"], ()),
    (r"^bottom-sheet/focus-indicator-colour/modal$", ["md.comp.sheet.bottom.focus.indicator.color"], ()),
    (r"^bottom-sheet/focus-indicator-offset/modal$", ["md.comp.sheet.bottom.focus.indicator.outline.offset"], ()),
    (r"^bottom-sheet/focus-indicator-thickness/modal$", ["md.comp.sheet.bottom.focus.indicator.thickness"], ()),
]
SIZE = {"xs": "xsmall", "s": "small", "m": "medium", "l": "large", "xl": "xlarge"}

# Audited parity allowlist for browser-checks/select-field-parity.pw.ts (#2105).
# select has no standalone spec-matrix file because it renders a text-field and
# is checked by computed-style parity against createTextField across filled,
# outlined, and baseline variants in states: rest, populated, hover, focus,
# disabled, error, error-focus.
#
# Only suffixes whose exact part, state, variant, and CSS property are genuinely
# compared by select-field-parity.pw.ts belong here. Everything else stays
# not-yet-measured:
# - *.menu.* (40): popup menu is never opened or read by select-field-parity.pw.ts
# - *.leading-icon.* (18): mountPair() never passes leadingIcon; readSnapshot() never reads it
# - *.error.hover.* (14): error-hover is not in states[]
# - *.caret.color / *.error.focus.caret.color (4): caretColor is not in readSnapshot()
# - *.trailing-icon.size (2): trailing only reads color and opacity, not box size
# - *.error(.focus).supporting-text.color (4): readSnapshot() reads .mtrl-text-field__supporting,
#   not .mtrl-text-field__helper--error where the error colour rule lives
# - *.label-text.populated.{size,line-height} (4): readSnapshot() does not read transform scale(0.75)
# - outlined-select tokens without an outlined-text-field counterpart (3)
# - tokens whose M3 spec differs from text-field (4, including the two baseline-only
#   overrides skipped in diffSnapshots)
# - outlined baseline-3.16-only rows (7): select-field-parity.pw.ts does not mount
#   data-material-compat="3.16" on outlined (guarded dynamically below as well)
SELECT_PARITY_SUFFIXES = {
    "filled": frozenset({
        "active-indicator.color",
        "active-indicator.height",
        "container.color",
        "container.height",
        "container.shape",
        "disabled.active-indicator.color",
        "disabled.active-indicator.height",
        "disabled.active-indicator.opacity",
        "disabled.container.color",
        "disabled.container.opacity",
        "disabled.input-text.color",
        "disabled.input-text.opacity",
        "disabled.label-text.color",
        "disabled.label-text.opacity",
        "disabled.supporting-text.color",
        "disabled.supporting-text.opacity",
        "disabled.trailing-icon.color",
        "disabled.trailing-icon.opacity",
        "error.active-indicator.color",
        "error.focus.active-indicator.color",
        "error.focus.input-text.color",
        "error.focus.label-text.color",
        "error.focus.trailing-icon.color",
        "error.input-text.color",
        "error.label-text.color",
        "error.trailing-icon.color",
        "focus.active-indicator.color",
        "focus.active-indicator.height",
        "focus.input-text.color",
        "focus.label-text.color",
        "focus.supporting-text.color",
        "hover.active-indicator.color",
        "hover.active-indicator.height",
        "hover.input-text.color",
        "hover.state-layer.color",
        "hover.state-layer.opacity",
        "hover.supporting-text.color",
        "hover.trailing-icon.color",
        "input-text.color",
        "input-text.font",
        "input-text.line-height",
        "input-text.size",
        "input-text.tracking",
        "input-text.weight",
        "label-text.color",
        "label-text.font",
        "label-text.line-height",
        "label-text.size",
        "label-text.tracking",
        "label-text.weight",
        "supporting-text.color",
        "supporting-text.font",
        "supporting-text.line-height",
        "supporting-text.size",
        "supporting-text.tracking",
        "supporting-text.weight",
        "trailing-icon.color",
    }),
    "outlined": frozenset({
        "container.height",
        "disabled.input-text.color",
        "disabled.input-text.opacity",
        "disabled.label-text.color",
        "disabled.label-text.opacity",
        "disabled.outline.color",
        "disabled.outline.opacity",
        "disabled.outline.width",
        "disabled.supporting-text.color",
        "disabled.supporting-text.opacity",
        "disabled.trailing-icon.color",
        "disabled.trailing-icon.opacity",
        "error.focus.input-text.color",
        "error.focus.label-text.color",
        "error.focus.outline.color",
        "error.focus.trailing-icon.color",
        "error.input-text.color",
        "error.label-text.color",
        "error.outline.color",
        "error.trailing-icon.color",
        "focus.input-text.color",
        "focus.label-text.color",
        "focus.supporting-text.color",
        "hover.input-text.color",
        "hover.label-text.color",
        "hover.outline.width",
        "hover.supporting-text.color",
        "hover.trailing-icon.color",
        "input-text.color",
        "input-text.font",
        "input-text.line-height",
        "input-text.size",
        "input-text.tracking",
        "input-text.weight",
        "label-text.color",
        "label-text.font",
        "label-text.line-height",
        "label-text.size",
        "label-text.tracking",
        "label-text.weight",
        "outline.width",
        "supporting-text.color",
        "supporting-text.font",
        "supporting-text.line-height",
        "trailing-icon.color",
    }),
}


def select_parity_counterpart(token_name):
    """Return (variant, counterpart_text_field_token) when select-field-parity:check
    truly compares `token_name` against text-field; otherwise None."""
    for variant in ("filled", "outlined"):
        prefix = f"md.comp.{variant}-select.text-field."
        if token_name.startswith(prefix):
            suffix = token_name[len(prefix):]
            if suffix in SELECT_PARITY_SUFFIXES[variant]:
                return variant, f"md.comp.{variant}-text-field.{suffix}"
            return None
    return None


def _is_baseline_316_row(row):
    return (
        "baseline-3.16" in (row.get("case") or "")
        or "Baseline 3.16" in (row.get("variant") or "")
    )


files_written = []
FAMILY_TOKENS = []


def build(slug, comp):
    tokens = [t for t in (comp.get("tokens") or []) if (t.get("token") or "").startswith("md.comp.")]
    if not tokens:
        return False
    page = comp.get("url") or f"https://m3.material.io/components/{slug}/specs"
    active_names = {t["token"] for t in tokens}
    token_values = {t["token"]: t.get("value") for t in tokens}

    rev = collections.defaultdict(set)
    compose_stats = {"total": 0, "mappedDirect": 0, "mappedByPointer": 0, "unmapped": 0}
    compose_unmapped = []
    fileset = FILES.get(norm(slug))
    if fileset is not None:
        for stem, setname in fileset.items():
            fn = stem + ".kt"
            entries = COMPOSE.get(fn, {})
            if setname is None:
                for sym in entries:
                    compose_stats["total"] += 1
                    compose_stats["unmapped"] += 1
                    compose_unmapped.append({"file": fn, "symbol": sym, "generated": None, "reason": "no M3 token set for this Compose file"})
                continue
            for sym in entries:
                compose_stats["total"] += 1
                gen = f"{setname}.{to_suffix(sym)}"
                if gen in active_names:
                    rev[gen].add(f"{stem}.{sym}")
                    compose_stats["mappedDirect"] += 1
                else:
                    compose_stats["unmapped"] += 1
                    compose_unmapped.append({"file": fn, "symbol": sym, "generated": gen, "reason": "no such active M3 token"})

    mat = matrix_for(slug)
    row_by_symbol = {}
    row_direct = {}
    sym_to_tokens = collections.defaultdict(set)
    for tok, syms in rev.items():
        for sy in syms:
            sym_to_tokens[sy].add(tok)
    row_tokens = {}
    if mat:
        for p in mat["component"]["properties"]:
            cr = p.get("compose") or {}
            sy = f"{cr['file'].replace('.kt', '')}.{cr['symbol']}" if cr.get("file") and cr.get("symbol") else None
            toks = set()
            m = re.search(r"(md\.[A-Za-z0-9_.\-]+)$", (p.get("spec", {}) or {}).get("section", "") or "")
            if m and m.group(1) in active_names:
                toks.add(m.group(1))
            pm = re.search(r"(md\.[A-Za-z0-9_.\-]+)", p.get("property", "") or "")
            if pm and pm.group(1) in active_names:
                toks.add(pm.group(1))
            st = (p.get("spec", {}) or {}).get("token")
            if st and st in active_names:
                toks.add(st)
            for alias in (p.get("m3Tokens") or []):
                if alias in active_names:
                    toks.add(alias)
            row_direct[id(p)] = set(toks)
            if sy and sy in sym_to_tokens:
                toks |= sym_to_tokens[sy]
            row_tokens[id(p)] = toks
            if sy:
                row_by_symbol.setdefault(sy, p)
        for p in mat["component"]["properties"]:
            rid = p.get("id", "")
            extra = set()
            for pat, templates, groups in SEM:
                m = re.match(pat, rid)
                if not m:
                    continue
                kw = {g: m.group(gi + 1) for gi, g in enumerate(groups)}
                if "s" in kw:
                    kw["s5"] = SIZE[kw["s"]]
                for tpl in templates:
                    extra.add(tpl.format(**kw) if kw else tpl)
            extra = {t for t in extra if t in active_names}
            if extra:
                row_tokens[id(p)] |= extra

    out = {
        "schema": 4,
        "family": norm(slug),
        "source": CATALOGUE.get("source") or "https://m3.material.io",
        "snapshot": M3_PIN["file"],
        "read": CATALOGUE.get("read") or M3_PIN.get("read") or "2026-12-06",
        "page": page,
        "activeTokens": len(tokens),
        "materialRef": REF,
        "materialRefNote": os.environ.get("M3_REF_NOTE", ""),
        "measured": {"material": {"version": REF_SHA, "date": MATERIAL_MEASURED_DATE}},
        "licence": "M3 reference values are cited to m3.material.io; derived fields come from token ids and values. No site content is copied.",
        "tokens": [],
    }
    unmapped = []
    for idx_in_family, t in enumerate(tokens):
        n = t["token"]
        set_name = t.get("set")
        group = "size" if set_name in SIZE_SET else ("colour" if set_name else "common")
        setg = {"group": group, "name": set_name, "component": norm(slug)}
        state = t.get("stateGroup") or "enabled"
        toggle = t.get("toggle") or "none"
        kind = t.get("kind") or "dimension"
        value = t.get("value")
        colour = None
        shape = None
        if isinstance(value, str):
            if value.startswith("md.sys.color."):
                k2 = re.sub(r"[^a-z0-9]", "", value[len("md.sys.color."):].lower())
                colour = {"role": value, "light": LIGHT.get(k2), "dark": DARK.get(k2)}
            elif value.startswith("md.sys.shape."):
                corner = pascal(".".join(value.split(".")[3:]))
                shape = {"corner": corner, "size": CORNER.get(corner)}
        syms = sorted(rev.get(n, []))
        def resolve_token_row(tok_name):
            cand_rows = []
            cand_direct = []
            if mat:
                for rid, toks in row_tokens.items():
                    if tok_name in toks:
                        pp = next((candidate for candidate in mat["component"]["properties"] if id(candidate) == rid), None)
                        if pp:
                            cand_rows.append(pp)
                            if tok_name in row_direct.get(rid, set()):
                                cand_direct.append(pp)
            for _extra in GLOBAL_ROWS.get(tok_name, []):
                if _extra not in cand_rows:
                    cand_rows.append(_extra)
                    cand_direct.append(_extra)
            if cand_rows:
                def verdict(candidate_row):
                    spec = (candidate_row.get("status") or {}).get("spec")
                    if spec == "drift" and candidate_row.get("candidate") is not True:
                        return 0
                    if spec == "drift":
                        return 1
                    if spec == "match":
                        return 2
                    return 3

                # A .font token prefers rows that cite it directly over rows mapped
                # only through a Compose typography symbol.
                candidates = cand_direct or cand_rows if tok_name.endswith(".font") else cand_rows
                return min(candidates, key=verdict)
            if tok_name in TOKEN_CLASS:
                planned = TOKEN_CLASS[tok_name]
                if planned.get("cid") and planned.get("key"):
                    return ROW_INDEX.get(planned["cid"] + "/" + planned["key"])
            return None

        row = resolve_token_row(n)
        if not row and norm(slug) == "text-fields":
            parity = select_parity_counterpart(n)
            if parity is not None:
                parity_variant, counterpart = parity
                if counterpart in token_values and token_values[counterpart] == value:
                    counter_row = resolve_token_row(counterpart)
                    # Outlined select-field-parity tests Expressive outlined only (not data-material-compat="3.16");
                    # filled tests both filled and baseline (whose appearance mixin matches 3.16 for filled).
                    if counter_row and (parity_variant != "outlined" or not _is_baseline_316_row(counter_row)):
                        row = counter_row
        mval = mres = None
        mstatus = "no-value"
        mreason = None
        mise = None
        if not row and n in TOKEN_CLASS:
            mstate = TOKEN_CLASS[n]["state"]
            mreason = TOKEN_CLASS[n].get("reason")
            if mstate == "measured-planned":
                mstate = "not-yet-measured"
                mreason = "planned row has no record association"
            mstatus = mstate
        if row:
            mv = row.get("material") or {}
            mval = mv.get("value")
            mres = (mv.get("resolved") or {}).get("radius")
            st = (row.get("status") or {}).get("spec")
            mstatus = {"match": "match", "drift": "differs", "no-value": "not-yet-measured"}.get(st, "not-yet-measured")
            if st == "no-value":
                mreason = "measured but no comparable value"
            # A declared not-measurable token with no comparable reference value
            # stays not-measurable: its row measures the library side only.
            declared = TOKEN_CLASS.get(n) or {}
            if declared.get("declared") and (row.get("spec") or {}).get("value") is None:
                mstatus = "not-measurable"
                mreason = declared.get("reason") or ""
                mval = None
                mres = None
            if st == "drift" and row.get("candidate") is True:
                mstatus = "drift-candidate"
        if not row and n in TOKEN_CLASS and TOKEN_CLASS[n]["state"] == "not-applicable":
            mstatus = TOKEN_CLASS[n]["state"]
            mreason = TOKEN_CLASS[n].get("reason")
            mval = None
            mres = None
        if not row and value is None and mstatus == "not-yet-measured":
            mstatus = "no-value"
            mreason = "Committed M3 catalogue carries no resolved value for this token (a null reference value yields no-value)."
            mval = None
            mres = None
        ni_entry = NOT_IMPLEMENTED.get((slug, n)) or NOT_IMPLEMENTED.get(n)
        if ni_entry and ni_entry.get("state") == "not-applicable":
            mstatus = "not-applicable"
            mval = None
            mres = None
            mreason = ni_entry.get("reason") or "Deprecated in the M3 catalogue"
            if ni_entry.get("replacement"):
                mise = None
        elif ni_entry and ni_entry.get("state") == "accepted-deviation":
            mstatus = "accepted-deviation"
            mval = None
            mres = None
            mreason = ni_entry.get("reason") or "Accepted deviation"
            if ni_entry.get("issue"):
                mise = "floor/material#%s" % ni_entry["issue"]
        elif ni_entry:
            mstatus = "not-implemented"
            mval = None
            mres = None
            stated = ni_entry.get("reason")
            mreason = stated if stated and stated != "The current M3 variant is missing from the library" else "the library does not implement this variant or API"
            if ni_entry.get("issue"):
                mise = "floor/material#%s" % ni_entry["issue"]
        fval = None
        fstatus = "no-value"
        if n in FL:
            fval = FL[n]
            fstatus = "has-value"
        elif n in FL_MAP:
            fval = FL_MAP[n].get("value")
            fstatus = FL_MAP[n].get("status", "has-value")
        cval = None
        cstatus = "no-value"
        if syms:
            cstatus = "has-value"
            cval = syms[0]
            rowc = None
            for sy in syms:
                if sy in row_by_symbol:
                    rowc = row_by_symbol[sy]
                    break
            if rowc:
                cval = (rowc.get("compose") or {}).get("value") or cval
                cstatus = {"match": "match", "drift": "differs", "no-value": "no-value"}.get(
                    (rowc.get("status") or {}).get("compose"), "no-value"
                )
        out["tokens"].append({
            "key": n,
            "component": norm(slug),
            "set": setg,
            "stateGroup": state,
            "toggle": toggle,
            "kind": kind,
            "position": {"set": setg["name"], "orderInSet": idx_in_family, "stateOrder": STATE_ORDER.get(state, 0)},
            "value": value,
            "resolvedValue": mres,
            "colour": colour,
            "shape": shape,
            "page": t.get("page") or page,
            "read": t.get("read") or "2026-12-06",
            "implementations": {
                "material": {
                    "value": mval,
                    "resolved": mres,
                    "status": mstatus,
                    "method": ("declared" if mstatus in ("not-implemented", "not-applicable", "accepted-deviation") else "measured"),
                    **({"reason": mreason} if mreason else {}),
                    **({"issue": mise} if mise else {}),
                },
                "compose": {"value": cval, "status": cstatus, "method": "declared"},
                "flutter": {"value": fval, "status": fstatus, "method": "declared"},
            },
        })
    if mat:
        for p in mat["component"]["properties"]:
            mv = p.get("material") or {}
            if mv.get("value") is None:
                continue
            if row_tokens.get(id(p)):
                continue
            prop = p.get("property") or ""
            rid = p.get("id") or ""
            if "density" in prop.lower() or "density" in rid.lower():
                reason = "density scaling; the active M3 set carries no density token"
            elif prop.strip().lower() in ("per-item size", "per-item visual variant", "per-item width option", "present", "absent"):
                reason = "behaviour or configuration row, not a token measurement"
            elif "focus" in prop.lower() and "indicator" in prop.lower():
                reason = "composite focus indicator (colour, thickness, offset); no single M3 token"
            elif "compat" in rid.lower():
                reason = "3.16 compatibility row; the active M3 set no longer carries it"
            else:
                reason = "measured layout or behaviour row with no M3 token counterpart"
            unmapped.append({"row": p.get("id"), "property": p.get("property"), "materialValue": mv.get("value"), "reason": reason})
        out["measuredUnmappedRows"] = unmapped
        rows_val = [p for p in mat["component"]["properties"] if (p.get("material") or {}).get("value") is not None]
        mapped_rows = [p for p in rows_val if row_tokens.get(id(p))]
        out["check"] = {
            "rowsWithMaterialValue": len(rows_val),
            "mappedRows": len(mapped_rows),
            "unmappedRows": len(rows_val) - len(mapped_rows),
            "materialTokens": sum(1 for tok in out["tokens"] if tok["implementations"]["material"]["status"] in ("match", "differs", "drift-candidate")),
            "note": "mappedRows + unmappedRows == rowsWithMaterialValue; materialTokens can exceed mappedRows only when one row binds several alias tokens",
        }
    out["compose"] = {
        "composeTokensTotal": compose_stats["total"],
        "mappedDirect": compose_stats["mappedDirect"],
        "mappedByPointer": compose_stats["mappedByPointer"],
        "unmapped": compose_stats["unmapped"],
        "check": {
            "sum": (compose_stats["mappedDirect"] + compose_stats["mappedByPointer"] + compose_stats["unmapped"]) == compose_stats["total"],
            "note": "mappedDirect + mappedByPointer + unmapped == composeTokensTotal",
        },
    }
    if compose_unmapped:
        out["composeUnmapped"] = compose_unmapped
    FAMILY_TOKENS.append((norm(slug), out["tokens"]))
    FAMILY_DOCS.append((norm(slug), out))
    files_written.append((
        norm(slug),
        len(tokens),
        sum(1 for tok in out["tokens"] if tok["implementations"]["material"]["status"] == "match"),
        sum(1 for tok in out["tokens"] if tok["implementations"]["material"]["status"] in ("match", "differs", "drift-candidate")),
        sum(1 for tok in out["tokens"] if tok["implementations"]["compose"]["status"] != "no-value"),
        sum(1 for tok in out["tokens"] if tok["implementations"]["flutter"]["status"] != "no-value"),
    ))
    return True


FAMILY_DOCS = []

components = CATALOGUE.get("components")
if not isinstance(components, dict) or not components:
    fail(f"{M3_PIN['file']} has no components")

done = []
skipped = []
for slug in sorted(components):
    if build(slug, components[slug]):
        done.append(slug)
    else:
        skipped.append(slug)

ref_compose = {}
ref_path = os.path.join(WT, "conformance/reference.json")
if os.path.isfile(ref_path):
    try:
        ref_compose = (json.loads(open(ref_path, encoding="utf-8").read()).get("reference") or {}).get("compose") or {}
    except Exception:
        ref_compose = {}

computed = compute_export_totals(
    FAMILY_TOKENS,
    compose_version=ref_compose.get("version"),
    compose_date=ref_compose.get("released"),
)
owners = computed["owners"]
totals = computed["totals"]
compose = computed["compose"]
per_family = computed["families"]
shared_keys = computed["sharedKeys"]

os.makedirs(OUT, exist_ok=True)
for fam_slug, doc in FAMILY_DOCS:
    doc["counts"] = per_family[fam_slug]
    doc["sharedKeys"] = shared_keys[fam_slug]
    for tok in doc["tokens"]:
        owner = owners.get(tok.get("key"))
        if owner and owner != fam_slug:
            tok["shared"] = True
            tok["owner"] = owner
    fn = os.path.join(OUT, f"{fam_slug}-family.json")
    with open(fn, "w", encoding="utf-8") as family_file:
        json.dump(doc, family_file, indent=1)

print("built", len(done), "skipped", len(skipped))
for row in files_written:
    print("%-24s active=%-4d mat=%-3d matMeasured=%-3d comp=%-3d fl=%d" % row)
if skipped:
    print("SKIPPED", skipped[:5])

# Set M3_EXPORT_GENERATED_AT (ISO-8601 UTC) in the publisher so totals.json and head.json share
# one timestamp; when unset, this script falls back to its own UTC clock.
generated_at = (
    (os.environ.get("M3_EXPORT_GENERATED_AT") or "").strip()
    or datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
)
material_stamp = {"commit": REF_SHA}
if REF_BRANCH:
    material_stamp["branch"] = REF_BRANCH
totals_path = os.path.join(OUT, "totals.json")
with open(totals_path, "w", encoding="utf-8") as totals_file:
    json.dump(
        {
            "schema": 1,
            "note": "unique md.comp.* token keys across the per-family files; each key is owned and counted once",
            "material": material_stamp,
            "generatedAt": generated_at,
            "totals": totals,
            "compose": compose,
            "families": per_family,
        },
        totals_file,
        indent=1,
    )
try:
    verify_export_agreement(OUT)
except ValueError as e:
    fail(f"totals/family agreement check failed: {e}", code=4)
# The live site requires a branch. A historical SHA without one is still
# valid for a totals-only comparison, but cannot identify a live export.
if REF_BRANCH:
    counts = dict(totals)
    counts["notApplicable"] = counts.pop("excludedNotApplicable")
    counts["noValue"] = counts.pop("excludedNoValue")
    counts["total"] = counts["denominator"] + counts["notApplicable"] + counts["noValue"]
    names = [f"{slug}-family.json" for slug in per_family] + ["totals.json"]
    files = []
    for name in sorted(names):
        with open(os.path.join(OUT, name), "rb") as payload:
            files.append({"name": name, "sha256": hashlib.sha256(payload.read()).hexdigest()})
    head = {
        "schema": 2,
        "material": material_stamp,
        "generatedAt": generated_at,
        "m3Snapshot": M3_PIN["file"],
        "counts": counts,
        "files": files,
    }
    # Publish the manifest last, after verifying the files it names.
    with open(os.path.join(OUT, "head.json"), "w", encoding="utf-8") as manifest:
        json.dump(head, manifest, indent=2)
        manifest.write("\n")
print(gate_line(totals))
