import json, re

URL = 'https://m3.material.io/components/navigation-drawer/specs'
spine_like = json.load(open('.tester-scratch/navdrawer-dsdb.json'))['system']
sets = {e['name']: e for e in spine_like['tokenSets']}
dgroups = {g['name']: (g.get('displayName') or g['name'].rsplit('/', 1)[-1]) for g in spine_like.get('displayGroups', [])}
values = {}
for v in spine_like['values']:
    name = v.get('name', '')
    if '/tokens/' in name and '/values/' in name:
        values.setdefault(name.split('/tokens/', 1)[1].split('/values/', 1)[0], []).append(
            {k: x for k, x in v.items() if k not in ('name', 'revisionId', 'revisionCreateTime', 'state', 'createTime')})
tokens = {t['tokenName']: t for t in spine_like['tokens'] if str(t.get('tokenName', '')).startswith('md.comp.')}
snap = json.load(open('conformance/compose-tokens-1.5.0.json'))['files']
ts = snap['TypeScaleTokens.kt']
CORNER_DP = {'CornerValueExtraSmall': '4dp', 'CornerValueSmall': '8dp', 'CornerValueMedium': '12dp',
             'CornerValueLarge': '16dp', 'CornerValueLargeIncreased': '20dp', 'CornerValueExtraLarge': '28dp'}

def spec_of(token):
    t = tokens.get(token)
    if not t:
        return None
    set_name, tid = t['name'].rsplit('/tokens/', 1)
    tsx = sets.get(set_name, {})
    payload = values.get(tid, [{}])[0]
    ref = payload.get('tokenName')
    length = payload.get('length')
    e = {'value': None, 'url': URL,
         'section': f"Tokens & specs · {tsx.get('displayName')} · {dgroups.get(t.get('displayGroup'), '')} · {t.get('displayName')}",
         'read': '2026-12-07', 'token': token}
    if ref and ref.startswith('md.sys.color.'):
        e['value'] = ''.join(p[:1].upper() + p[1:] for p in ref[len('md.sys.color.'):].split('-'))
    elif ref and ref.startswith('md.sys.shape.corner.'):
        name = ref.rsplit('.', 1)[-1]
        e['value'] = 'CornerFull' if name == 'full' else 'CornerLargeEnd' if name == 'large-end' else 'CornerLargeTop'
        e['resolved'] = {'radius': 'circle (CornerFull)'} if name == 'full' else {'radius': '16dp'}
    elif ref and ref.startswith('md.sys.elevation.'):
        level = ref.rsplit('.', 1)[-1]
        e['value'] = ''.join(p[:1].upper() + p[1:] for p in level.split('-'))
        e['resolved'] = {'elevation': {'level0': '0dp', 'level1': '1dp', 'level2': '3dp', 'level3': '6dp'}[level]}
    elif ref and ref.startswith('md.sys.state.') and ref.endswith('state-layer-opacity'):
        which = ref.split('.')[3]
        e['value'] = {'hover': '0.08', 'focus': '0.1', 'pressed': '0.1'}[which]
    elif ref and ref.startswith('md.sys.typescale.'):
        role = ref.split('typescale.')[1].rsplit('.', 1)[0]
        if role.endswith('.prominent'):
            e['value'] = 'Medium'
            return e
        sym = {'label-large': 'LabelLarge', 'title-small': 'TitleSmall'}[role]
        raw = lambda f: ts[sym + f]['value']
        num = lambda f: raw(f).replace('.sp', '').replace('sp', '').replace('.0', '')
        e['value'] = sym
        e['resolved'] = {'size': f"{num('Size')}pt", 'lineHeight': f"{num('LineHeight')}pt",
                         'tracking': f"{num('Tracking')}pt", 'weight': {'TypefaceTokens.WeightRegular': '400', 'TypefaceTokens.WeightMedium': '500'}[raw('Weight')]}
    elif ref == 'md.sys.state.focus-indicator.inner-offset':
        return None
    elif length:
        e['value'] = f"{length['value']}dp"
    else:
        return None
    return e

rows = {}
for ln in open('scripts/conformance/navigation-drawer-bindings.ts'):
    m = re.search(r'\["([\w/-]+)"', ln)
    cm = re.search(r'// (md\.comp\.[\w.-]+)$', ln.rstrip())
    if not m or not cm:
        continue
    e = spec_of(cm.group(1))
    if e:
        rows[f'navigation-drawer/{m.group(1)}'] = e

# Surgical text insertion: append entries before the closing brace with repo escapes.
text = open('conformance/spec-values.json').read()
order = ["value", "url", "section", "read", "token", "resolved"]
def field(f, v):
    if isinstance(v, dict):
        members = ',\n'.join(f'      {json.dumps(k2)}: {json.dumps(v2)}' for k2, v2 in v.items())
        return f'{f}: {{\n{members}\n    }}'
    return f'{f}: {json.dumps(v)}'
def entry(k, e):
    fields = ',\n'.join('    ' + field(json.dumps(f), e[f]) for f in order if f in e)
    return f'  {json.dumps(k)}: {{\n{fields}\n  }}'
existing = set(json.loads(text))
new = [k for k in rows if k not in existing]
prefix = text.rstrip()[:-1].rstrip()
assert prefix.endswith('}')
rebuilt = prefix + ',\n' + ',\n'.join(entry(k, rows[k]) for k in new) + '\n}\n'
open('conformance/spec-values.json', 'w').write(rebuilt)
json.load(open('conformance/spec-values.json'))
print('entries added:', len(new))

# spec-sections: index under the SINGULAR url, escaped, merged with existing.
reg = json.load(open('conformance/spec-sections.json'))
existing_sections = set(reg['pages'].get(URL, []))
sections = {e['section'] for e in rows.values()}
reg['pages'][URL] = sorted(existing_sections | sections)
reg['updated'] = '2026-12-07'
reg['updatedPages'] = [URL]
open('conformance/spec-sections.json', 'w').write(json.dumps(reg, indent=2) + '\n')
print('sections indexed under singular:', len(sections - existing_sections), 'new')
