import json, re, collections, glob, os, subprocess, sys, traceback
CACHE=os.environ.get("M3_EXPORT_CACHE","/home/floor/.cache/m3-dsdb-cache")
INDEX=os.environ.get("M3_EXPORT_INDEX","/home/floor/.cache/m3-dsdb-index.json")
FLUT=os.environ.get("M3_EXPORT_FLUTTER","/home/floor/repos/team-briefs/library-flutter-3.50.2-20261206")
REPO=os.environ.get("M3_MATRIX_WORKTREE","/home/floor/repos/material-conformance")
OUT=os.environ.get("M3_EXPORT_OUT","/tmp/md3io-6b-dry2")
COMPOSE=json.load(open(os.environ.get("M3_EXPORT_COMPOSE","/tmp/compose-next.json")))["files"]
idx=json.load(open(INDEX))
# carbon slugs
slugs=[os.path.basename(f)[len("carbon-"):-len(".json")] for f in glob.glob(os.path.join(CACHE,"carbon-*.json"))]
def norm(s): return re.sub(r"[^a-z0-9]+","-",s.lower()).strip("-")
WT=os.environ.get("M3_MATRIX_WORKTREE", REPO)
sys.path.insert(0, os.path.join(WT, "scripts/conformance/md3io"))
from generator_guard import classify, generator_failure  # noqa: E402
from export_totals import gate_line, global_totals  # noqa: E402
def token_classes():
    """Three states must stay apart: measured rows, not-yet-measured (manual), not-measurable.
    A component whose generator fails fails the whole export: a quiet not-yet-measured would
    still reconcile, so the sums cannot catch it."""
    try:
        ids=subprocess.run(["bun","scripts/conformance/token-generator.ts","--list"],cwd=WT,capture_output=True,text=True,check=True).stdout.split()
    except Exception as e:
        print("token_classes: generator unavailable:", e, file=sys.stderr)
        raise SystemExit(3)
    fault=os.environ.get("M3_EXPORT_FAULT","")
    def run(cid):
        generator_failure(cid, fault)
        done=subprocess.run(["bun","scripts/conformance/token-generator.ts",cid,"--json"],cwd=WT,capture_output=True,text=True)
        if done.returncode != 0:
            raise RuntimeError((done.stderr or done.stdout or "exit %d" % done.returncode).strip().splitlines()[-1])
        return json.loads(done.stdout)
    return classify(ids, run)
TOKEN_CLASS=token_classes()

def resolver_classes():
    """The resolver's catalogue carries the not-implemented rows the generator does not: a token
    whose variant or API the library lacks, with the single issue that tracks it; the accepted
    deviations the ruling covers, which stay in the denominator and leave measured."""
    cls={}
    script=('import { resolveCatalogue } from "./scripts/conformance/reference-resolver";'
            'const rows = resolveCatalogue();'
            'console.log(JSON.stringify(rows.filter(r => r.state === "not-implemented" ||'
            ' r.state === "accepted-deviation" ||'
            ' (r.state === "not-applicable" && r.inDenominator === false))'
            '.map(r => ({ token: r.token, cataloguePage: r.cataloguePage, state: r.state, issue: r.issue, issueKey: r.issueKey,'
            ' reasonCode: r.reasonCode, replacement: r.replacement, reason: r.reason }))));')
    try:
        out=subprocess.run(["bun","-e",script],cwd=WT,capture_output=True,text=True,check=True).stdout
        for r in json.loads(out):
            entry={"issue":r.get("issue"),"issueKey":r.get("issueKey"),"state":r.get("state"),
                   "reasonCode":r.get("reasonCode"),"replacement":r.get("replacement"),"reason":r.get("reason")}
            if r.get("cataloguePage"):
                cls[(r["cataloguePage"], r["token"])]=entry
            else:
                cls[r["token"]]=entry
    except Exception as e:
        print("resolver_classes: resolver unavailable:", e)
    return cls
NOT_IMPLEMENTED=resolver_classes()

SLUG_ALIAS={"Floating action buttons (FABs)":"floating-action-button","Extended FAB":"extended-fab","FAB menu":"fab-menu",
 "Buttons":"buttons","Icon buttons":"icon-buttons","Button groups":"button-groups","Split buttons":"split-button","Segmented buttons":"segmented-buttons",
 "App bars":"app-bars","Bottom sheets":"bottom-sheets","Cards":"cards","Date pickers":"date-pickers","Time pickers":"time-pickers",
 "Radio button":"radio-button","Navigation bar":"navigation-bar","Navigation drawer":"navigation-drawer","Navigation rail":"navigation-rail",
 "Progress indicators":"progress-indicators","Text fields":"text-fields","Side sheets":"side-sheets","Scroll fields":"scroll-fields","Loading indicator":"loading-indicator"}
def slug_for(display):
    if display in SLUG_ALIAS: return SLUG_ALIAS[display]
    n=norm(display)
    base=n.replace("fabs","fab").replace("indicators","indicator")
    best=None; bs=-1
    for s in slugs:
        score=0
        if s==n: score=100
        elif s==base: score=90
        elif s.startswith(n) or n.startswith(s): score=70
        else:
            w1=set(n.split("-")); w2=set(s.split("-")); inter=len(w1&w2)
            score=inter*10-len(w1^w2)
        if score>bs: bs=score; best=s
    return best
REF=os.environ.get("M3_MATRIX_REF","origin/next")
REF_SHA=subprocess.run(["git","-C",REPO,"rev-parse",REF],capture_output=True,text=True).stdout.strip()
# matrix list + records from REF
mat_files=subprocess.run(["git","-C",REPO,"ls-tree","--name-only",REF,"conformance/matrix/"],capture_output=True,text=True).stdout.split()
mat_files=[f.split("/")[-1] for f in mat_files if f.endswith(".json") and "matrix/index" not in f]
MAT={}
def matrix_paths():
    out={}
    for f in mat_files:
        try:
            d=json.loads(subprocess.run(["git","-C",REPO,"show",f"{REF}:conformance/matrix/{f}"],capture_output=True,text=True,check=True).stdout)
            out[f]=d
        except Exception: pass
    return out
MAT=matrix_paths()
ROW_INDEX={}
for _rec in MAT.values():
    for _p in ((_rec.get("component") or {}).get("properties") or []):
        if _p.get("id"): ROW_INDEX[_p["id"]]=_p
# A token can be measured in another component's record (a select token inside text-field.json,
# for one). The family-local lookup below stays first; this index lets a token read the rows any
# record carries, so a real measurement is not reported as not-yet-measured.
GLOBAL_ROWS={}
for _rec in MAT.values():
    for _p in ((_rec.get("component") or {}).get("properties") or []):
        _toks=set()
        _sec=(_p.get("spec") or {}).get("section") or ""
        _m=re.search(r"(md\.[A-Za-z0-9_.\-]+)$", _sec)
        if _m: _toks.add(_m.group(1))
        _st=(_p.get("spec") or {}).get("token")
        if _st: _toks.add(_st)
        for _a in (_p.get("m3Tokens") or []): _toks.add(_a)
        for _t in _toks: GLOBAL_ROWS.setdefault(_t,[]).append(_p)
MATRIX_ALIAS={"floating-action-button":"fab","icon-buttons":"icon-button","segmented-buttons":"segmented-button","button-groups":"button-group","cards":"card","toolbars":"toolbar","app-bars":"app-bar","bottom-sheets":"bottom-sheet","side-sheets":"side-sheet","date-pickers":"datepicker","time-pickers":"timepicker","progress-indicators":"progress","radio-button":"radio","text-fields":"text-field"}
def matrix_for(slug):
    name=MATRIX_ALIAS.get(slug,slug)
    cands=[f for f in MAT if f[:-5]==name]
    if not cands:
        cands=[f for f in MAT if f[:-5]==name.rstrip("s")]
    if not cands:
        cands=[f for f in MAT if name.startswith(f[:-5]) or f[:-5].startswith(name)]
    if not cands:
        for f,d in MAT.items():
            for p in d.get("component",{}).get("properties",[]):
                if slug.split("-")[0] in (p.get("spec",{}).get("url") or ""): cands=[f]; break
            if cands: break
    return MAT[cands[0]] if cands else None
# flutter: exact key map
FL={}
for f in glob.glob(os.path.join(FLUT,"*.json")):
    try: d=json.load(open(f))
    except Exception: continue
    if "version" in d:
        for k,v in d.items():
            if k!="version": FL.setdefault(k,v)
# text utils
_WORD=re.compile(r'[A-Z][a-z0-9]*|[A-Z]+(?![a-z])')
_MERGE=[("Label","Text"),("State","Layer"),("Shadow","Color"),("Icon","Label"),("Between","Space"),("Leading","Space"),("Trailing","Space"),("Inner","Corner"),("Corner","Size"),("Close","Button"),("List","Item"),("Leading","Button"),("Trailing","Button"),("Leading","Icon"),("Trailing","Icon"),("Supporting","Text"),("Text","Field"),("Active","Indicator"),("Period","Selector"),("Time","Selector"),("Clock","Dial"),("Line","Height"),("Input","Text"),("Top","Space"),("Range","Selection"),("Icon","Button")]
def to_suffix(nm):
    w=_WORD.findall(nm); out=[]; i=0
    while i<len(w):
        if i+2<len(w) and (w[i],w[i+1],w[i+2])==("Icon","Label","Space"): out.append("icon-label-space"); i+=3; continue
        if i+2<len(w) and (w[i],w[i+1],w[i+2])==("Trailing","Supporting","Text"): out.append("trailing-supporting-text"); i+=3; continue
        if i+2<len(w) and (w[i],w[i+1],w[i+2])==("Icon","Button","Space"): out.append("icon-button-space"); i+=3; continue
        pair=next(((a,b) for a,b in _MERGE if a==w[i] and i+1<len(w) and b==w[i+1]),None)
        if pair: out.append(w[i].lower()+"-"+w[i+1].lower()); i+=2; continue
        out.append(w[i].lower()); i+=1
    s=".".join(out)
    for a,b in [("inner.hovered.corner.corner-size","inner-corner.hovered.corner-size"),("inner.pressed.corner.corner-size","inner-corner.pressed.corner-size"),("trailing.inner.selected.corner.corner-size.percent","trailing-button.inner-corner.selected.corner-size"),("trailing.icon.size","trailing-button.icon.size"),("outer.corner.corner-size.percent","outer-corner.corner-size")]: s=s.replace(a,b)
    return s.replace(".label.",".label-text.").replace(".corner-size.percent",".corner-size")
def pascal(s): return "".join(w[:1].upper()+w[1:] for w in re.split(r"[-_. ]",s) if w)
CORNER={"CornerValueExtraSmall":"4dp","CornerValueSmall":"8dp","CornerValueMedium":"12dp","CornerValueLarge":"16dp","CornerValueExtraLarge":"28dp","CornerFull":None}
STATE_ORDER={"enabled":0,"hovered":1,"focused":2,"pressed":3,"disabled":4}
VARIANT_WORDS={"standard","vibrant","docked","floating","elevated","filled","outlined","tonal","text","branded","primary","secondary","tertiary","surface","connected","expressive","baseline","round","square","active","horizontal","vertical","segmented","large","medium","small","xsmall","xlarge","fab","docked"}
SIZE_SET={"xsmall","small","medium","large","xlarge"}
def derive(token, setname=None, setdisplay=None):
    parts=token.split(".")[2:]; state="enabled"; toggle="none"
    for p in parts:
        if p=="disabled": state="disabled"
        elif p in ("hover","hovered") and state=="enabled": state="hovered"
        elif p in ("focus","focused") and state=="enabled": state="focused"
        elif p=="pressed" and state=="enabled": state="pressed"
        elif p=="selected": toggle="selected"
        elif p=="unselected": toggle="unselected"
    segs=[p for p in (setname or "").split(".")[3:] if p]
    size=next((p for p in segs if p in SIZE_SET),None)
    variant=next((p for p in segs if p not in SIZE_SET),None)
    group=None; name=None
    if setdisplay:
        dparts=[x.strip() for x in setdisplay.split(" - ")]
        low=[x.lower() for x in dparts]
        if "color" in low:
            group="colour"; idx=low.index("color"); name=dparts[idx+1].lower() if idx+1<len(dparts) else None
        elif "size" in low:
            group="size"; idx=low.index("size"); name=dparts[idx+1].lower() if idx+1<len(dparts) else None
        elif "common" in low or "(baseline)" in low:
            group="common"
    if group is None:
        if setdisplay and " - " in setdisplay:
            tail=[x.strip().lower() for x in setdisplay.split(" - ")][-1]
            if tail in SIZE_SET:
                group="size"; name=tail
            elif tail not in ("common","baseline",""):
                group="colour"; name=tail
            else:
                group="common"
        elif size: group="size"; name=size
        elif variant and variant not in ("menus","menu"): group="colour"; name=variant
        else: group="common"
    setg={"group":group,"name":name}
    last=parts[-1]
    kind=("colour" if last=="color" else "shape" if ("shape" in parts or last=="corner-size") else "elevation" if last in ("elevation","shadow-color")
      else "typography" if last in ("font","weight","tracking","line-height","type","text-style") else "number" if last in ("opacity","multiplier")
      else "duration" if "duration" in parts else "easing" if ("easing" in parts or "motion" in parts) else "dimension")
    return setg,state,toggle,kind
def palette():
    def hexc(v):
        m=re.match(r"Color\(red = (\d+), green = (\d+), blue = (\d+)",str(v))
        return "#%02X%02X%02X"%tuple(map(int,m.groups())) if m else None
    pal={k:hexc(v.get("value")) for k,v in COMPOSE.get("PaletteTokens.kt",{}).items()}
    def scheme(nm): return {re.sub(r"[^a-z0-9]","",k.lower()): pal.get(str(v.get("value")).split(".")[-1]) for k,v in COMPOSE.get(nm,{}).items()}
    return scheme("ColorLightTokens.kt"),scheme("ColorDarkTokens.kt")
LIGHT,DARK=palette()
PINNED={}; PINNED_COMPOSE={}
try:
    pinned=json.loads(subprocess.run(["git","-C",REPO,"show","origin/chore/m3-bindings-generator:conformance/m3-tokens-2026-12-01_23-50-07.json"],capture_output=True,text=True,check=True).stdout)
    NAME2SLUG={"button":"buttons","icon-button":"icon-buttons","button-group":"button-groups","split-button":"split-button","segmented-button":"segmented-buttons","fab":"floating-action-button","extended-fab":"extended-fab","fab-menu":"fab-menu"}
    for cid,c in pinned["components"].items():
        slug=NAME2SLUG.get(cid,cid)
        PINNED[slug]={t["token"] for t in c["tokens"]}
        PINNED_COMPOSE[slug]={t["token"]:set(t.get("compose") or []) for t in c["tokens"]}
except Exception as e:
    print("pinned load failed",e)
# flutter pointer mapping (targets -> active tokens)
FL_MAP={}
try:
    flp=json.loads(subprocess.run(["git","-C",REPO,"show","origin/chore/m3-bindings-generator:conformance/flutter-tokens-3.50.2.json"],capture_output=True,text=True,check=True).stdout)
    FL_VALS={}
    for fn,entries in flp.get("files",{}).items():
        for k,v in entries.items():
            if k!="version": FL_VALS[k]=v
    for fk,m in flp.get("mapping",{}).get("tokens",{}).items():
        for tgt in (m.get("targets") or []):
            FL_MAP.setdefault(tgt,{"value":FL_VALS.get(fk),"status":"has-value" if m.get("verdict")=="equal" else "differs-from-M3"})
except Exception as e:
    print("flutter mapping load failed",e)
FILES={
 "buttons":{"BaselineButtonTokens":"md.comp.button","TonalButtonTokens":"md.comp.button.tonal","FilledButtonTokens":"md.comp.filled-button","ElevatedButtonTokens":"md.comp.elevated-button","OutlinedButtonTokens":"md.comp.outlined-button","TextButtonTokens":"md.comp.text-button","FilledTonalButtonTokens":"md.comp.filled-tonal-button","ButtonXSmallTokens":"md.comp.button.xsmall","ButtonSmallTokens":"md.comp.button.small","ButtonMediumTokens":"md.comp.button.medium","ButtonLargeTokens":"md.comp.button.large","ButtonXLargeTokens":"md.comp.button.xlarge"},
 "icon-buttons":{"IconButtonTokens":"md.comp.icon-button","FilledIconButtonTokens":"md.comp.filled-icon-button","FilledTonalIconButtonTokens":"md.comp.filled-tonal-icon-button","OutlinedIconButtonTokens":None,"XSmallIconButtonTokens":"md.comp.icon-button.xsmall","SmallIconButtonTokens":"md.comp.icon-button.small","MediumIconButtonTokens":"md.comp.icon-button.medium","LargeIconButtonTokens":"md.comp.icon-button.large","XLargeIconButtonTokens":"md.comp.icon-button.xlarge"},
 "button-groups":{"ButtonGroupSmallTokens":"md.comp.button-group.standard.small","ConnectedButtonGroupSmallTokens":"md.comp.button-group.connected.small"},
 "split-button":{"SplitButtonXSmallTokens":"md.comp.split-button.xsmall","SplitButtonSmallTokens":"md.comp.split-button.small","SplitButtonMediumTokens":"md.comp.split-button.medium","SplitButtonLargeTokens":"md.comp.split-button.large","SplitButtonXLargeTokens":"md.comp.split-button.xlarge"},
 "segmented-buttons":{"OutlinedSegmentedButtonTokens":"md.comp.outlined-segmented-button"},
 "floating-action-button":{"FabBaselineTokens":"md.comp.fab","FabPrimaryContainerTokens":"md.comp.fab.primary-container","FabSecondaryContainerTokens":"md.comp.fab.secondary-container","FabSmallTokens":"md.comp.fab.small","FabMediumTokens":"md.comp.fab.medium","FabLargeTokens":"md.comp.fab.large"},
 "extended-fab":{"ExtendedFabPrimaryTokens":"md.comp.extended-fab.primary","ExtendedFabSmallTokens":"md.comp.extended-fab.small","ExtendedFabMediumTokens":"md.comp.extended-fab.medium","ExtendedFabLargeTokens":"md.comp.extended-fab.large"},
 "fab-menu":{"FabMenuBaselineTokens":"md.comp.fab-menu"},
 "app-bars":{"AppBarTokens":"md.comp.app-bar","AppBarSmallTokens":"md.comp.top-app-bar.small","AppBarMediumTokens":"md.comp.top-app-bar.medium","AppBarLargeTokens":"md.comp.top-app-bar.large","AppBarMediumFlexibleTokens":"md.comp.app-bar.medium-flexible","AppBarLargeFlexibleTokens":"md.comp.app-bar.large-flexible"},
 "badges":{"BadgeTokens":"md.comp.badge"},
 "bottom-sheets":{"SheetBottomTokens":"md.comp.sheet.bottom"},
 "cards":{"ElevatedCardTokens":"md.comp.elevated-card","FilledCardTokens":"md.comp.filled-card","OutlinedCardTokens":"md.comp.outlined-card"},
 "checkbox":{"CheckboxTokens":"md.comp.checkbox"},
 "chips":{"AssistChipTokens":"md.comp.assist-chip","ChipsTokens":"md.comp.chips","FilterChipTokens":"md.comp.filter-chip","InputChipTokens":"md.comp.input-chip","SuggestionChipTokens":"md.comp.suggestion-chip"},
 "date-pickers":{"DateInputModalTokens":"md.comp.date-input.modal","DatePickerModalTokens":"md.comp.date-picker.modal"},
 "dialogs":{"DialogTokens":"md.comp.dialog"},
 "divider":{"DividerTokens":"md.comp.divider"},
 "lists":{"ListTokens":"md.comp.list","ReorderListTokens":"md.comp.list.reorder","RevealListTokens":"md.comp.list.reveal","ExpandedListTokens":"md.comp.list.expand"},
 "loading-indicator":{"LoadingIndicatorTokens":"md.comp.loading-indicator"},
 "menus":{"MenuTokens":"md.comp.menu","StandardMenuTokens":"md.comp.menus.standard","VibrantMenuTokens":"md.comp.menus.vibrant","SegmentedMenuTokens":None},
 "navigation-bar":{"NavigationBarTokens":"md.comp.navigation-bar","NavigationBarHorizontalItemTokens":"md.comp.nav-bar.item.horizontal","NavigationBarVerticalItemTokens":"md.comp.nav-bar.item.vertical"},
 "navigation-drawer":{"NavigationDrawerTokens":"md.comp.navigation-drawer"},
 "navigation-rail":{"NavigationRailBaselineItemTokens":"md.comp.nav-rail.item","NavigationRailCollapsedTokens":"md.comp.nav-rail.collapsed","NavigationRailColorTokens":"md.comp.nav-rail","NavigationRailExpandedTokens":"md.comp.nav-rail.expanded","NavigationRailHorizontalItemTokens":"md.comp.nav-rail.item.horizontal","NavigationRailVerticalItemTokens":"md.comp.nav-rail.item.vertical"},
 "progress-indicators":{"CircularProgressIndicatorTokens":"md.comp.circular-progress-indicator","LinearProgressIndicatorTokens":"md.comp.linear-progress-indicator","ProgressIndicatorTokens":"md.comp.progress-indicator"},
 "radio-button":{"RadioButtonTokens":"md.comp.radio-button"},
 "search":{"SearchBarTokens":"md.comp.search-bar","SearchViewTokens":"md.comp.search-view"},
 "sliders":{"SliderTokens":"md.comp.slider"},
 "snackbar":{"SnackbarTokens":"md.comp.snackbar"},
 "switch":{"SwitchTokens":"md.comp.switch"},
 "tabs":{"PrimaryNavigationTabTokens":"md.comp.primary-navigation-tab","SecondaryNavigationTabTokens":"md.comp.secondary-navigation-tab"},
 "text-fields":{"FilledAutocompleteTokens":"md.comp.filled-autocomplete","OutlinedAutocompleteTokens":"md.comp.outlined-autocomplete","FilledTextFieldTokens":"md.comp.filled-text-field","OutlinedTextFieldTokens":"md.comp.outlined-text-field"},
 "time-pickers":{"TimeInputTokens":"md.comp.time-input","TimePickerTokens":"md.comp.time-picker"},
 "toolbars":{"DockedToolbarTokens":"md.comp.toolbar.docked","FloatingToolbarTokens":"md.comp.toolbar.floating"},
 "tooltips":{"PlainTooltipTokens":"md.comp.plain-tooltip","RichTooltipTokens":"md.comp.rich-tooltip"},
}
files_written=[]
FAMILY_TOKENS=[]
def build(display):
    ent=idx.get(display) or {}
    raw=os.path.join(CACHE, ent.get("file",""))
    if not os.path.exists(raw): return None
    x=json.load(open(raw))
    sets_by_path={}
    for st in x["system"].get("tokenSets",[]):
        nm=st.get("name","")
        if nm: sets_by_path[nm.split("/tokenSets/")[-1]]=st
    def set_of(t):
        nm=t.get("name","")
        if "/tokenSets/" not in nm: return None
        return sets_by_path.get(nm.split("/tokenSets/")[1].split("/")[0])
    def deprecated_set(t):
        st=set_of(t)
        if not st: return False
        txt=(st.get("displayName","")+" "+st.get("description","")).lower()
        return "deprecated" in txt
    tokens=[t for t in x["system"]["tokens"] if t.get("tokenName","").startswith("md.comp.") and not deprecated_set(t)]
    pinned_names=PINNED.get(slug_for(display))
    if pinned_names:
        tokens=[t for t in tokens if t["tokenName"] in pinned_names]
    if not tokens: return None
    slug=slug_for(display) or norm(display)
    page=f"https://m3.material.io/components/{slug}/specs"
    # values via resource join
    valmap={}
    path_name={t["name"]:t for t in x["system"]["tokens"] if t.get("name")}
    for v in x["system"].get("values",[]):
        base=v.get("name","").split("/values/")[0]; tok=path_name.get(base)
        if tok:
            payload={k:v[k] for k in v if k not in ("name","revisionId","revisionCreateTime","state","createTime")}
            if payload: valmap.setdefault(tok["tokenName"],payload)
    # token rest (after md.comp.<root>)
    tok_rest={}
    tok_set={}; tok_setdisplay={}
    for t in tokens:
        parts=t["tokenName"].split("."); tok_rest[t["tokenName"]]=".".join(parts[2:])
        st=set_of(t)
        tok_set[t["tokenName"]]=st.get("tokenSetName") if st else None
        tok_setdisplay[t["tokenName"]]=st.get("displayName") if st else None
    # compose mapping: suffix tail match + filename affinity
    rev=collections.defaultdict(set)
    compose_stats={"total":0,"mappedDirect":0,"mappedByPointer":0,"unmapped":0}
    compose_unmapped=[]
    all_tokens={}
    for t in x["system"]["tokens"]:
        n=t.get("tokenName","")
        if not n.startswith("md.comp."): continue
        all_tokens[n]={"token":t,"set":set_of(t)}
    active_names={t["tokenName"] for t in tokens}
    FILESET=FILES.get(norm(slug_for(display) or ""))
    if FILESET is not None:
        for stem,setname in FILESET.items():
            fn=stem+".kt"; entries=COMPOSE.get(fn,{})
            if setname is None:
                for sym in entries:
                    compose_stats["total"]+=1; compose_stats["unmapped"]+=1
                    compose_unmapped.append({"file":fn,"symbol":sym,"generated":None,"reason":"no M3 token set for this Compose file"})
                continue
            for sym in entries:
                compose_stats["total"]+=1
                suf=to_suffix(sym); gen=f"{setname}.{suf}"
                if gen in active_names:
                    rev[gen].add(f"{stem}.{sym}"); compose_stats["mappedDirect"]+=1; continue
                rec=all_tokens.get(gen)
                if rec is None:
                    compose_stats["unmapped"]+=1; compose_unmapped.append({"file":fn,"symbol":sym,"generated":gen,"reason":"no such M3 token"}); continue
                desc=(rec["set"].get("description") or "") if rec["set"] else ""
                targets=[]
                for m in re.finditer(r"(md\.comp\.[A-Za-z0-9_.\-]+(?:\.\(size\))?)", desc):
                    cand=m.group(1)
                    if "(size)" in cand:
                        for size in ("xsmall","small","medium","large","xlarge"):
                            targets.append(cand.replace("(size)",size))
                    else:
                        targets.append(cand)
                hit=None
                for tg in targets:
                    repl=f"{tg}.{suf}"
                    if repl in active_names: hit=repl; break
                if hit:
                    rev[hit].add(f"{stem}.{sym}"); compose_stats["mappedByPointer"]+=1; continue
                reason=("pointer targets have no token of that suffix" if targets else
                        "deprecated with no explicit pointer" if "deprecated" in ((rec["set"].get("description") or "")+(rec["set"].get("displayName") or "")).lower() else
                        "token exists but is not active")
                compose_stats["unmapped"]+=1; compose_unmapped.append({"file":fn,"symbol":sym,"generated":gen,"reason":reason})
    if slug in PINNED_COMPOSE:
        rev.clear()
        for tok,syms in PINNED_COMPOSE[slug].items():
            if syms: rev[tok]=set(syms)
    mat=matrix_for(slug)
    row_by_symbol={}
    sym_to_tokens=collections.defaultdict(set)
    for tok,syms in rev.items():
        for sy in syms: sym_to_tokens[sy].add(tok)
    row_tokens={}
    if mat:
        for p in mat["component"]["properties"]:
            cr=p.get("compose") or {}
            sy=f"{cr['file'].replace('.kt','')}.{cr['symbol']}" if cr.get("file") and cr.get("symbol") else None
            toks=set()
            m=re.search(r"(md\.[A-Za-z0-9_.\-]+)$", (p.get("spec",{}) or {}).get("section","") or "")
            if m and m.group(1) in tok_rest: toks.add(m.group(1))
            # Some rows name their M3 token only in the property text, e.g. the tabs
            # "Divider tone · md.comp.primary-navigation-tab.divider.color".
            pm=re.search(r"(md\.[A-Za-z0-9_.\-]+)", p.get("property","") or "")
            if pm and pm.group(1) in tok_rest: toks.add(pm.group(1))
            st=(p.get("spec",{}) or {}).get("token")
            if st and st in tok_rest: toks.add(st)
            for alias in (p.get("m3Tokens") or []):
                if alias in tok_rest: toks.add(alias)
            if sy and sy in sym_to_tokens: toks |= sym_to_tokens[sy]
            row_tokens[id(p)]=toks
            if sy: row_by_symbol.setdefault(sy,p)
        # Row-semantic bindings: rows whose id names the M3 part directly while
        # their section/Compose citation cannot express it. From the conformance lead, 2026-12-06:
        # reconcile measuredUnmappedRows against the active M3 set.
        SIZE={"xs":"xsmall","s":"small","m":"medium","l":"large","xl":"xlarge"}
        S="(xs|s|m|l|xl)"
        SEM=[
          (r"^button-group/button-height/(standard|connected)(?:/(?:round|square))?/"+S+"$",
           ["md.comp.button-group.{k}.{s5}.container.height"],("k","s")),
          (r"^button-group/pressed-corner/"+S+"$",
           ["md.comp.button-group.connected.{s5}.pressed.inner-corner.corner-size"],("s",)),
          (r"^button-group/gap/connected$",
           ["md.comp.button-group.connected.%s.between-space"%z for z in ("xsmall","small","medium","large","xlarge")],()),
          (r"^button-group/gap/standard$",["md.comp.button-group.standard.small.between-space"],()),
          (r"^button/container-height/tonal-baseline/rest$",["md.comp.button.container.height"],()),
          (r"^button/icon-size/(?:tonal-)?baseline/rest$",["md.comp.button.icon.size"],()),
          (r"^button/outline-width/outlined/"+S+"$",["md.comp.button.{s5}.outlined.outline.width"],("s",)),
          (r"^card/state-layer-opacity/(elevated|filled|outlined)/(dragged|hover)$",
           ["md.comp.{k}-card.{st}.state-layer.opacity"],("k","st")),
          (r"^checkbox/box-height/default$",["md.comp.checkbox.container.height"],()),
          (r"^checkbox/box-width/default$",["md.comp.checkbox.container.width"],()),
          (r"^chips/avatar-size/input$",["md.comp.input-chip.with-avatar.avatar.size"],()),
          (r"^chips/avatar-corner/input$",["md.comp.input-chip.with-avatar.avatar.shape"],()),
          (r"^chips/icon-size/assist$",["md.comp.assist-chip.with-icon.icon.size"],()),
          (r"^chips/leading-padding-avatar/input$",["md.comp.chips.input.with-avatar.padding.leading"],()),
          (r"^chips/leading-padding-with-icon/(assist|filter|suggestion)$",["md.comp.chips.with-leading-icon.padding.leading"],()),
          (r"^chips/leading-padding/filter$",["md.comp.chips.filter.padding.leading"],()),
          (r"^datepicker/container-height/docked-day/rest$",["md.comp.date-picker.docked.date.container.height"],()),
          (r"^dialog/divider-height/basic$",["md.comp.dialog.with-divider.divider.height"],()),
          (r"^extended-fab/icon-label-gap/(large|medium)$",["md.comp.extended-fab.{k}.icon-label-space"],("k",)),
          (r"^list/divider-bottom-space/standard/rest$",["md.comp.list.divider.bottom-space"],()),
          (r"^list/leading-space/standard/rest$",["md.comp.list.list-item.leading-space"],()),
          (r"^list/label-left-padding$",["md.comp.list.list-item.leading-space"],()),
          (r"^list/trailing-space/three-line/rest$",["md.comp.list.list-item.trailing-space"],()),
          (r"^menu/divider-height/baseline/rest$",["md.comp.menu.divider.height"],()),
          (r"^menu/item-height/baseline/rest$",["md.comp.menu.list-item.container.height"],()),
          (r"^navigation-bar/container-height/vertical$",["md.comp.navigation-bar.container.height"],()),
          (r"^navigation-rail/item-height/expanded$",["md.comp.nav-rail.item.container.height"],()),
          (r"^search/trailing-icon/contained$",["md.comp.search-bar.icon.size"],()),
          (r"^snackbar/height/single-line$",["md.comp.snackbar.with-single-line.container.height"],()),
          (r"^snackbar/height/two-lines$",["md.comp.snackbar.with-two-lines.container.height"],()),
          (r"^text-field/height/filled$",["md.comp.filled-text-field.container.height"],()),
          (r"^tooltip/padding-horizontal/plain$",["md.comp.plain-tooltip.padding.horizontal"],()),
          (r"^tooltip/padding-vertical/plain$",["md.comp.plain-tooltip.padding.vertical"],()),
          (r"^tooltip/gap-trigger/plain/above$",["md.comp.plain-tooltip.gap.trigger-tooltip"],()),
          (r"^toolbar/container-elevation/floating-horizontal-no-fab/rest$",["md.comp.toolbar.floating.container.elevation"],()),
          (r"^app-bar/leading-icon-size/small$",["md.comp.app-bar.small.icon.size"],()),
          (r"^app-bar/leading-inset/small$",["md.comp.app-bar.leading-space"],()),
          (r"^top-app-bar/leading-space/small/rest$",["md.comp.app-bar.leading-space"],()),
          (r"^top-app-bar/trailing-space/small/rest$",["md.comp.app-bar.trailing-space"],()),
          (r"^split-button/gap/size-"+S+"$",["md.comp.split-button.{s5}.between-space"],("s",)),
          (r"^bottom-sheet/container-colour/modal$",["md.comp.sheet.bottom.docked.container.color"],()),
          (r"^bottom-sheet/container-elevation/modal$",["md.comp.sheet.bottom.docked.modal.container.elevation"],()),
          (r"^bottom-sheet/container-elevation/standard$",["md.comp.sheet.bottom.docked.standard.container.elevation"],()),
          (r"^bottom-sheet/corner/minimized-modal$",["md.comp.sheet.bottom.docked.minimized.container.shape"],()),
          (r"^bottom-sheet/corner/modal-partial$",["md.comp.sheet.bottom.docked.container.shape"],()),
          (r"^bottom-sheet/drag-handle-colour/modal$",["md.comp.sheet.bottom.docked.drag-handle.color"],()),
          (r"^bottom-sheet/drag-handle-height/modal$",["md.comp.sheet.bottom.docked.drag-handle.height"],()),
          (r"^bottom-sheet/drag-handle-width/modal$",["md.comp.sheet.bottom.docked.drag-handle.width"],()),
          (r"^bottom-sheet/focus-indicator-colour/modal$",["md.comp.sheet.bottom.focus.indicator.color"],()),
          (r"^bottom-sheet/focus-indicator-offset/modal$",["md.comp.sheet.bottom.focus.indicator.outline.offset"],()),
          (r"^bottom-sheet/focus-indicator-thickness/modal$",["md.comp.sheet.bottom.focus.indicator.thickness"],()),
        ]
        for p in mat["component"]["properties"]:
            rid=p.get("id","")
            extra=set()
            for pat,templates,groups in SEM:
                m=re.match(pat,rid)
                if not m: continue
                kw={}
                for gi,g in enumerate(groups):
                    kw[g]=m.group(gi+1)
                if "s" in kw: kw["s5"]=SIZE[kw["s"]]
                for tpl in templates:
                    extra.add(tpl.format(**kw) if kw else tpl)
            extra={t for t in extra if t in active_names}
            if extra: row_tokens[id(p)] |= extra
    out={"schema":4,"family":norm(slug),"source":"https://m3.material.io design-system database (dsdb)","carbon":"2026-12-01_23-50-07","read":"2026-12-06","page":page,"activeTokens":len(tokens),
      "materialRef":REF,"materialRefNote":os.environ.get("M3_REF_NOTE",""),
      "measured":{"material":{"version":REF_SHA,"date":"2026-12-07"}},
      "licence":"M3 reference values are cited to m3.material.io; derived fields come from token ids and values. No site content is copied.","tokens":[]}
    used=set(); unmapped=[]
    for t in tokens:
        n=t["tokenName"]; setg,state,toggle,kind=derive(n, tok_set.get(n), tok_setdisplay.get(n)); setg["component"]=norm(slug)
        payload=valmap.get(n); value=None; colour=None; shape=None
        if isinstance(payload,dict):
            if "length" in payload:
                ln=payload["length"]
                if "value" in ln: value=f'{ln["value"]}'+("%" if ln.get("unit")=="PERCENT" else "dp")
                else: value=str(ln)
            elif "opacity" in payload: value=str(payload["opacity"])
            elif "tokenName" in payload:
                ref=payload["tokenName"]; value=ref
                if ref.startswith("md.sys.color."):
                    k2=re.sub(r"[^a-z0-9]","",ref[len("md.sys.color."):].lower())
                    colour={"role":ref,"light":LIGHT.get(k2),"dark":DARK.get(k2)}
                elif ref.startswith("md.sys.shape."):
                    corner=pascal(".".join(ref.split(".")[3:])); shape={"corner":corner,"size":CORNER.get(corner)}
        syms=sorted(rev.get(n,[]))
        row=None
        token_rows=[]
        for rid,toks in row_tokens.items():
            if n in toks:
                pp=next((candidate for candidate in mat["component"]["properties"] if id(candidate)==rid),None)
                if pp: token_rows.append(pp); used.add(rid)
        for _extra in GLOBAL_ROWS.get(n,[]):
            if _extra not in token_rows: token_rows.append(_extra)
        if token_rows:
            # A token can be measured in more than one case. Take the worst verdict across its
            # rows - a differing row must never be hidden behind a matching one - and show the
            # value of a row that carries that verdict.
            def verdict(candidate_row):
                spec=(candidate_row.get("status") or {}).get("spec")
                if spec=="drift" and candidate_row.get("candidate") is not True: return 0
                if spec=="drift": return 1
                if spec=="match": return 2
                return 3
            row=min(token_rows,key=verdict)
        if not row and n in TOKEN_CLASS:
            planned=TOKEN_CLASS[n]
            if planned.get("cid") and planned.get("key"):
                row=ROW_INDEX.get(planned["cid"]+"/"+planned["key"])
                if row: used.add(id(row))
        mval=mres=None; mstatus="no-value"; mreason=None; mstate=None; mise=None
        if not row and n in TOKEN_CLASS:
            mstate=TOKEN_CLASS[n]["state"]; mreason=TOKEN_CLASS[n].get("reason")
            if mstate=="measured-planned":
                mstate="not-yet-measured"; mreason="planned row has no record association"
            mstatus=mstate
        if row:
            mv=row.get("material") or {}; mval=mv.get("value"); mres=(mv.get("resolved") or {}).get("radius")
            st=(row.get("status") or {}).get("spec")
            mstatus={"match":"match","drift":"differs","no-value":"not-yet-measured"}.get(st,"not-yet-measured")
            if st=="no-value": mreason="measured but no comparable value"
            if st=="drift" and row.get("candidate") is True: mstatus="drift-candidate"
        if not row and n in TOKEN_CLASS and TOKEN_CLASS[n]["state"]=="not-applicable":
            mstatus=TOKEN_CLASS[n]["state"]; mreason=TOKEN_CLASS[n].get("reason"); mval=None; mres=None
        ni_entry=NOT_IMPLEMENTED.get((slug, n)) or NOT_IMPLEMENTED.get(n)
        if ni_entry and ni_entry.get("state")=="not-applicable":
            mstatus="not-applicable"; mval=None; mres=None
            mreason=ni_entry.get("reason") or "Deprecated in the M3 catalogue"
            if ni_entry.get("replacement"): mise=None
        elif ni_entry and ni_entry.get("state")=="accepted-deviation":
            mstatus="accepted-deviation"; mval=None; mres=None
            mreason=ni_entry.get("reason") or "Accepted deviation"
            if ni_entry.get("issue"): mise="floor/material#%s" % ni_entry["issue"]
        elif ni_entry:
            mstatus="not-implemented"; mval=None; mres=None
            mreason="the library does not implement this variant or API"
            mise="floor/material#%s" % ni_entry["issue"]
        fval=None; fstatus="no-value"
        if n in FL: fval=FL[n]; fstatus="has-value"
        elif n in FL_MAP: fval=FL_MAP[n].get("value"); fstatus=FL_MAP[n].get("status","has-value")
        cval=None; cstatus="no-value"
        if syms:
            cstatus="has-value"; cval=syms[0]
            rowc=None
            for sy in syms:
                if sy in row_by_symbol: rowc=row_by_symbol[sy]; break
            if rowc:
                cval=(rowc.get("compose") or {}).get("value") or cval
                cstatus={"match":"match","drift":"differs","no-value":"no-value"}.get((rowc.get("status") or {}).get("compose"),"no-value")
        out["tokens"].append({"key":n,"component":norm(slug),"set":setg,"stateGroup":state,"toggle":toggle,"kind":kind,
          "position":{"set":setg["name"],"orderInSet":t.get("orderInDisplayGroup"),"stateOrder":STATE_ORDER[state]},
          "value":value,"resolvedValue":mres,"colour":colour,"shape":shape,"page":page,"read":"2026-12-06",
          "implementations":{"material":{"value":mval,"resolved":mres,"status":mstatus,"method":("declared" if mstatus in ("not-implemented","not-applicable","accepted-deviation") else "measured"),**({"reason":mreason} if mreason else {}),**({"issue":mise} if mise else {})},
            "compose":{"value":cval,"status":cstatus,"method":"declared"},
            "flutter":{"value":fval,"status":fstatus,"method":"declared"}}})
    if mat:
        for p in mat["component"]["properties"]:
            mv=p.get("material") or {}
            if mv.get("value") is None: continue
            if row_tokens.get(id(p)): continue
            prop=(p.get("property") or "")
            rid=p.get("id") or ""
            if "density" in prop.lower() or "density" in rid.lower():
                reason="density scaling; the active M3 set carries no density token"
            elif prop.strip().lower() in ("per-item size","per-item visual variant","per-item width option") or prop.strip().lower() in ("present","absent"):
                reason="behaviour or configuration row, not a token measurement"
            elif "focus" in prop.lower() and "indicator" in prop.lower():
                reason="composite focus indicator (colour, thickness, offset); no single M3 token"
            elif "compat" in rid.lower():
                reason="3.16 compatibility row; the active M3 set no longer carries it"
            else:
                reason="measured layout or behaviour row with no M3 token counterpart"
            unmapped.append({"row":p.get("id"),"property":p.get("property"),"materialValue":mv.get("value"),"reason":reason})
        out["measuredUnmappedRows"]=unmapped
    if mat:
        rows_val=[p for p in mat["component"]["properties"] if (p.get("material") or {}).get("value") is not None]
        mapped_rows=[p for p in rows_val if row_tokens.get(id(p))]
        out["check"]={"rowsWithMaterialValue":len(rows_val),"mappedRows":len(mapped_rows),"unmappedRows":len(rows_val)-len(mapped_rows),
                      "materialTokens":sum(1 for t in out["tokens"] if t["implementations"]["material"]["status"] in ("match","differs","drift-candidate")),
                      "note":"mappedRows + unmappedRows == rowsWithMaterialValue; materialTokens can exceed mappedRows only when one row binds several alias tokens"}
    out["compose"]={"composeTokensTotal":compose_stats["total"],"mappedDirect":compose_stats["mappedDirect"],
                    "mappedByPointer":compose_stats["mappedByPointer"],"unmapped":compose_stats["unmapped"],
                    "check":{"sum":(compose_stats["mappedDirect"]+compose_stats["mappedByPointer"]+compose_stats["unmapped"])==compose_stats["total"],
                             "note":"mappedDirect + mappedByPointer + unmapped == composeTokensTotal"}}
    if compose_unmapped: out["composeUnmapped"]=compose_unmapped
    FAMILY_TOKENS.append((norm(slug), out["tokens"]))
    fn=os.path.join(OUT,f"{norm(slug)}-family.json")
    json.dump(out,open(fn,"w"),indent=1)
    files_written.append((norm(slug),len(tokens),sum(1 for t in out["tokens"] if t["implementations"]["material"]["status"]=="match"),sum(1 for t in out["tokens"] if t["implementations"]["material"]["status"] in ("match","differs","drift-candidate")),sum(1 for t in out["tokens"] if t["implementations"]["compose"]["status"]!="no-value"),sum(1 for t in out["tokens"] if t["implementations"]["flutter"]["status"]!="no-value")))
    return True
done=[]; skipped=[]
for display in idx:
    try:
        if build(display): done.append(display)
        else: skipped.append(display)
    except Exception as e:
        if not skipped: print("FIRST ERROR\n"+traceback.format_exc())
        skipped.append(f"{display}: {e}")
print("built",len(done),"skipped",len(skipped))
for row in files_written: print("%-24s active=%-4d mat=%-3d matMeasured=%-3d comp=%-3d fl=%d"%row)
if skipped: print("SKIPPED",skipped[:5])
totals=global_totals(FAMILY_TOKENS)
json.dump({"schema":1,"note":"unique md.comp.* token keys across the per-family files","totals":totals},open(os.path.join(OUT,"totals.json"),"w"),indent=1)
print(gate_line(totals))
