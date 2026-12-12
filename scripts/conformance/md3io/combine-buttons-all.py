import json, os
base = "/home/floor/repos/team-briefs/md3io"
order = ["buttons", "icon-buttons", "button-groups", "split-button",
         "segmented-buttons", "floating-action-button", "extended-fab", "fab-menu"]
files = {f: json.load(open(os.path.join(base, f + "-family.json"))) for f in order}
out = {}
out["schema"] = files["buttons"]["schema"]
out["family"] = "buttons-all"
out["source"] = files["buttons"]["source"]
out["carbon"] = files["buttons"]["carbon"]
out["read"] = files["buttons"]["read"]
out["licence"] = files["buttons"]["licence"]
tokens, seen = [], set()
for f in order:
    for t in files[f].get("tokens", []):
        key = t.get("key")
        if key in seen:
            continue
        seen.add(key)
        tokens.append(t)
out["tokens"] = tokens
unmapped = []
for f in order:
    unmapped.extend(files[f].get("measuredUnmappedRows") or [])
out["measuredUnmappedRows"] = unmapped
out["measured"] = files["buttons"].get("measured")
compose = {"composeTokensTotal": 0, "mappedDirect": 0, "mappedByPointer": 0, "unmapped": 0}
note = None
check = None
for f in order:
    c = files[f].get("compose") or {}
    for k in compose:
        compose[k] += c.get(k, 0)
    check = c.get("check") or check
compose["check"] = {"sum": compose["mappedDirect"] + compose["mappedByPointer"] + compose["unmapped"] == compose["composeTokensTotal"],
                    "note": "mappedDirect + mappedByPointer + unmapped == composeTokensTotal"}
out["compose"] = compose
path = os.path.join(base, "buttons-family-all.json")
json.dump(out, open(path + ".tmp", "w"), indent=1, ensure_ascii=False)
os.replace(path + ".tmp", path)
print("tokens", len(tokens), "unmapped", len(unmapped), "compose", compose)
