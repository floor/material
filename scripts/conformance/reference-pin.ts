// reference-pin.ts — verify the pinned reference files the conformance scripts read.
//
// The measurement reads only committed files named in conformance/reference.json:
// the M3 dsdb token file and the Flutter token file. Each pin carries the sha256 of
// the committed file; a missing file or a changed byte fails. No script fetches the
// network at measurement time.
//
//   bun scripts/conformance/reference-pin.ts            # verify every pin
//   bun scripts/conformance/reference-pin.ts --json     # machine-readable result

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Pin = { file: string; sha256: string; read: string; url: string };
const root = join(import.meta.dir, "../..");
const reference = JSON.parse(readFileSync(join(root, "conformance/reference-pins.json"), "utf8")) as {
  pins: Record<string, Pin>;
};

const refresh = process.argv.includes("--refresh-m3");
const failures: string[] = [];
if (!refresh) for (const [name, pin] of Object.entries(reference.pins)) {
  if (!pin.file || !pin.sha256) continue;
  const path = join(root, pin.file);
  if (!existsSync(path)) { failures.push(`${name}: missing ${pin.file}`); continue; }
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (digest !== pin.sha256) failures.push(`${name}: ${pin.file} sha256 ${digest}, pinned ${pin.sha256}`);
}

if (!refresh) if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ ok: failures.length === 0, failures }, null, 1));
} else if (failures.length) {
  for (const failure of failures) console.error(`reference-pin: ${failure}`);
  console.error(`reference-pin: ${failures.length} pin(s) failed`);
  process.exit(1);
} else {
  console.log(`reference-pin: ${Object.values(reference.pins).filter(p => p.file && p.sha256).length} pinned files verified`);
}

// ---------------------------------------------------------------------------
// Re-pinning. A pin is never overwritten in place: the refresh writes a NEW
// dated/carbon-named file, prints the diff against the current pin, and leaves
// reference.json for a reviewed one-line change.
//
//   bun scripts/conformance/reference-pin.ts --refresh-m3 --from <raw-snapshot.json> \
//       --date 2026-12-06 --compose conformance/compose-tokens-1.5.0.json
//
// The raw snapshot is one TOKEN_TABLE export per component (the shape the
// material-token-reader client writes): components[].tokens[] with tokenName,
// tokenSetName, deprecated and values[].payload. The committed file keeps only
// ACTIVE tokens (id, set, resolved value, page, read, Compose citations) and a
// deprecated COUNT per component — never the capture itself; the raw snapshot
// stays in the private library.
// ---------------------------------------------------------------------------

type RawToken = {
  tokenName: string;
  displayName: string | null;
  tokenSet: string | null;
  tokenSetName: string | null;
  deprecated: string | null;
  values: { payload: Record<string, unknown> }[];
};
type RawComponent = { displayName: string; tokens: RawToken[] };

const PAGES: Record<string, string> = {
  button: "https://m3.material.io/components/buttons/specs",
  "icon-button": "https://m3.material.io/components/icon-buttons/specs",
  "button-group": "https://m3.material.io/components/button-groups/specs",
  "split-button": "https://m3.material.io/components/split-button/specs",
  "segmented-button": "https://m3.material.io/components/segmented-buttons/specs",
  fab: "https://m3.material.io/components/floating-action-button/specs",
  "extended-fab": "https://m3.material.io/components/extended-fab/specs",
  "fab-menu": "https://m3.material.io/components/fab-menu/specs",
};
const IDS: Record<string, string> = {
  Buttons: "button", "Icon buttons": "icon-button", "Button groups": "button-group", "Split buttons": "split-button",
  "Segmented buttons": "segmented-button", "Floating action buttons (FABs)": "fab", "Extended FAB": "extended-fab", "FAB menu": "fab-menu",
};
// Compose file -> the M3 token sets a row in it can cite (both naming generations).
const COMPOSE_PREFIXES: Record<string, Record<string, string[]>> = {
  Buttons: {
    "BaselineButtonTokens.kt": ["md.comp.button"], "TonalButtonTokens.kt": ["md.comp.button"],
    "FilledButtonTokens.kt": ["md.comp.filled-button", "md.comp.button.filled"],
    "ElevatedButtonTokens.kt": ["md.comp.elevated-button", "md.comp.button.elevated"],
    "OutlinedButtonTokens.kt": ["md.comp.outlined-button", "md.comp.button.outlined"],
    "TextButtonTokens.kt": ["md.comp.text-button", "md.comp.button.text"],
    "FilledTonalButtonTokens.kt": ["md.comp.filled-tonal-button", "md.comp.button.tonal"],
    "ButtonXSmallTokens.kt": ["md.comp.button.xsmall"], "ButtonSmallTokens.kt": ["md.comp.button.small"],
    "ButtonMediumTokens.kt": ["md.comp.button.medium"], "ButtonLargeTokens.kt": ["md.comp.button.large"],
    "ButtonXLargeTokens.kt": ["md.comp.button.xlarge"],
  },
  "Icon buttons": {
    "IconButtonTokens.kt": ["md.comp.icon-button", "md.comp.icon-button.standard"],
    "FilledIconButtonTokens.kt": ["md.comp.filled-icon-button", "md.comp.icon-button.filled"],
    "FilledTonalIconButtonTokens.kt": ["md.comp.filled-tonal-icon-button", "md.comp.icon-button.tonal"],
    "OutlinedIconButtonTokens.kt": ["md.comp.outlined-icon-button", "md.comp.icon-button.outlined"],
    "XSmallIconButtonTokens.kt": ["md.comp.icon-button.xsmall"], "SmallIconButtonTokens.kt": ["md.comp.icon-button.small"],
    "MediumIconButtonTokens.kt": ["md.comp.icon-button.medium"], "LargeIconButtonTokens.kt": ["md.comp.icon-button.large"],
    "XLargeIconButtonTokens.kt": ["md.comp.icon-button.xlarge"],
  },
  "Button groups": {
    "ButtonGroupSmallTokens.kt": ["md.comp.button-group.standard.small"],
    "ConnectedButtonGroupSmallTokens.kt": ["md.comp.button-group.connected.small"],
    "ButtonXSmallTokens.kt": ["md.comp.button.xsmall"], "ButtonSmallTokens.kt": ["md.comp.button.small"],
    "ButtonMediumTokens.kt": ["md.comp.button.medium"], "ButtonLargeTokens.kt": ["md.comp.button.large"],
    "ButtonXLargeTokens.kt": ["md.comp.button.xlarge"],
  },
  "Split buttons": {
    "SplitButtonXSmallTokens.kt": ["md.comp.split-button.xsmall"], "SplitButtonSmallTokens.kt": ["md.comp.split-button.small"],
    "SplitButtonMediumTokens.kt": ["md.comp.split-button.medium"], "SplitButtonLargeTokens.kt": ["md.comp.split-button.large"],
    "SplitButtonXLargeTokens.kt": ["md.comp.split-button.xlarge"],
  },
  "Segmented buttons": { "OutlinedSegmentedButtonTokens.kt": ["md.comp.outlined-segmented-button"] },
  "Floating action buttons (FABs)": {
    "FabBaselineTokens.kt": ["md.comp.fab"], "FabPrimaryContainerTokens.kt": ["md.comp.fab.primary-container"],
    "FabSecondaryContainerTokens.kt": ["md.comp.fab.secondary-container"], "FabSmallTokens.kt": ["md.comp.fab.small"],
    "FabMediumTokens.kt": ["md.comp.fab.medium"], "FabLargeTokens.kt": ["md.comp.fab.large"],
  },
  "Extended FAB": {
    "ExtendedFabPrimaryTokens.kt": ["md.comp.extended-fab.primary", "md.comp.extended-fab"],
    "ExtendedFabSmallTokens.kt": ["md.comp.extended-fab.small"], "ExtendedFabMediumTokens.kt": ["md.comp.extended-fab.medium"],
    "ExtendedFabLargeTokens.kt": ["md.comp.extended-fab.large"],
  },
  "FAB menu": { "FabMenuBaselineTokens.kt": ["md.comp.fab-menu"] },
};

const MERGE: [string, string][] = [
  ["Label", "Text"], ["State", "Layer"], ["Shadow", "Color"], ["Icon", "Label"], ["Between", "Space"],
  ["Leading", "Space"], ["Trailing", "Space"], ["Inner", "Corner"], ["Corner", "Size"], ["Close", "Button"],
  ["List", "Item"], ["Leading", "Button"], ["Trailing", "Button"],
];
export function toSuffix(name: string): string {
  const words = name.match(/[A-Z][a-z0-9]*|[A-Z]+(?![a-z])/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    if (i + 2 < words.length && words[i] === "Icon" && words[i + 1] === "Label" && words[i + 2] === "Space") {
      out.push("icon-label-space"); i += 3; continue;
    }
    const pair = MERGE.find(([a, b]) => a === words[i] && b === words[i + 1]);
    if (pair) { out.push(`${words[i].toLowerCase()}-${words[i + 1].toLowerCase()}`); i += 2; continue; }
    out.push(words[i].toLowerCase()); i += 1;
  }
  return out.join(".")
    .replace("inner.hovered.corner.corner-size", "inner-corner.hovered.corner-size")
    .replace("inner.pressed.corner.corner-size", "inner-corner.pressed.corner-size")
    .replace("trailing.inner.selected.corner.corner-size.percent", "trailing-button.inner-corner.selected.corner-size")
    .replace("trailing.icon.size", "trailing-button.icon.size")
    .replace("outer.corner.corner-size.percent", "outer-corner.corner-size")
    .replaceAll(".label.", ".label-text.")
    .replaceAll(".corner-size.percent", ".corner-size");
}
export function candidates(suffix: string): string[] {
  const set = new Set([suffix, suffix.replaceAll("focused", "focus").replaceAll("hovered", "hover"),
    suffix.replaceAll("focus", "focused").replaceAll("hover", "hovered")]);
  for (const v of [...set]) {
    if (v.startsWith("icon.") || /^(pressed|disabled|focused|focus|hovered|hover|selected|unselected|dragged)\.icon\./.test(v)) set.add(`with-icon.${v}`);
    if (v.startsWith("label.")) set.add(`label-text.${v.slice("label.".length)}`);
    if (v === "color") set.add("icon.color");
    if (v === "opacity") set.add("icon.opacity");
    const stateColour = v.match(/^(disabled|focused|hovered|pressed|selected|unselected)\.(color|opacity)$/);
    if (stateColour) set.add(`${stateColour[1]}.icon.${stateColour[2]}`);
    const seg = v.split(".");
    if (seg.length >= 2 && ["color", "opacity"].includes(seg.at(-1)!) && !seg.slice(0, -1).some(p => ["container", "outline", "label-text", "shadow"].includes(p)) && !seg.includes("icon"))
      set.add(`${seg.slice(0, -1).join(".")}.icon.${seg.at(-1)}`);
    const lt = v.match(/^(selected|unselected|disabled|focused|focus|hovered|hover|pressed)\.label-text\.(color|opacity)$/);
    if (lt) set.add(`label-text.${lt[1]}.${lt[2]}`);
    const lt2 = v.match(/^label-text\.(selected|unselected|disabled|focused|focus|hovered|hover|pressed)\.(color|opacity)$/);
    if (lt2) set.add(`${lt2[1]}.label-text.${lt2[2]}`);
    if (v.startsWith("uniform.")) set.add(`default.${v.slice("uniform.".length)}`);
  }
  return [...set];
}

function sysValues(directory: string | null): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  if (!directory) return map;
  for (const file of readdirSync(directory).filter(name => name.startsWith("TOKEN_TABLE."))) {
    const data = JSON.parse(readFileSync(join(directory, file), "utf8")) as {
      system?: { tokens?: { name?: string; tokenName?: string }[]; values?: Record<string, unknown>[] };
    };
    const pathName = new Map((data.system?.tokens ?? []).filter(t => t.name).map(t => [t.name!, t.tokenName]));
    for (const value of data.system?.values ?? []) {
      const base = String(value.name ?? "").split("/values/")[0];
      const name = pathName.get(base);
      if (!name || !name.startsWith("md.sys.")) continue;
      const { name: _n, tokenName: _t, revisionId: _r, revisionCreateTime: _c, state: _s, createTime: _cr, ...payload } = value;
      if (!map.get(name) || Object.keys(payload).length) map.set(name, payload);
    }
  }
  return map;
}

function displayRef(ref: string, sys: Map<string, Record<string, unknown>>): string {
  const pascal = (value: string) => value.split(/[-_. ]/).filter(Boolean).map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
  if (ref.startsWith("md.sys.color.")) return ref;
  if (ref.startsWith("md.sys.state.")) {
    const base = sys.get(ref);
    if (base && typeof base.opacity === "number") return String(base.opacity);
    const length = base?.length as { value: number; unit?: string } | undefined;
    if (length) return `${length.value}${length.unit === "PERCENT" ? "%" : "dp"}`;
    return pascal(ref.split(".").pop()!);
  }
  if (ref.startsWith("md.sys.measurement.")) {
    const base = sys.get(ref);
    const length = base?.length as { value: number } | undefined;
    if (length) return `${length.value}dp`;
    return pascal(ref.split(".").pop()!);
  }
  if (ref.startsWith("md.sys.shape.")) return pascal(ref.split(".").slice(3).join("."));
  return pascal(ref.split(".").pop()!);
}

function valueOf(payload: Record<string, unknown> | undefined, sys: Map<string, Record<string, unknown>>): string | null {
  if (!payload) return null;
  const length = payload.length as { value: number; unit?: string } | undefined;
  if (length) return `${length.value}${length.unit === "PERCENT" ? "%" : "dp"}`;
  if (typeof payload.opacity === "number") return String(payload.opacity);
  if (typeof payload.tokenName === "string") return displayRef(payload.tokenName, sys);
  if (payload.type) return "type";
  return null;
}

async function refreshM3(args: string[]) {
  const from = args[args.indexOf("--from") + 1];
  if (!from) throw new Error("--refresh-m3 needs --from <raw-snapshot.json>");
  const composePath = args.includes("--compose") ? args[args.indexOf("--compose") + 1] : null;
  const sysCache = args.includes("--sys-cache") ? args[args.indexOf("--sys-cache") + 1] : null;

  const sys = sysValues(sysCache);
  const raw = JSON.parse(readFileSync(from, "utf8")) as { carbonVersion?: string; components: RawComponent[] };
  const carbon = raw.carbonVersion ?? "unknown";
  const target = join(root, "conformance", `m3-tokens-${carbon}.json`);
  if (existsSync(target)) throw new Error(`${target} already exists: a pin is never overwritten — fetch a newer carbon version or choose a dated name`);

  const compose = composePath ? (JSON.parse(readFileSync(composePath, "utf8")) as { files: Record<string, Record<string, unknown>> }).files : {};
  const family = (n: string) => n.startsWith("md.comp.") || n.startsWith("md.outlined-icon-button") || n.startsWith("md.fab.");
  const reverse = new Map<string, Set<string>>();
  for (const component of raw.components) {
    const id = IDS[component.displayName];
    if (!id) continue;
    const active = new Set(component.tokens.filter(t => family(t.tokenName) && t.deprecated === null).map(t => t.tokenName));
    for (const [file, prefixes] of Object.entries(COMPOSE_PREFIXES[component.displayName] ?? {})) {
      for (const symbol of Object.keys(compose[file] ?? {})) {
        const suffix = toSuffix(symbol);
        for (const prefix of prefixes) for (const candidate of candidates(suffix)) {
          if (candidate.startsWith(prefix + ".") && active.has(candidate)) {
            const entry = reverse.get(candidate) ?? new Set<string>();
            entry.add(`${file.replace(".kt", "")}.${symbol}`);
            reverse.set(candidate, entry);
          }
        }
      }
    }
  }
  const output = {
    schema: 1, source: "https://m3.material.io design-system database (dsdb)", carbon, read: args[args.indexOf("--date") + 1] ?? new Date().toISOString().slice(0, 10),
    client: "material-token-reader",
    licence: "M3 reference values are cited to m3.material.io as the specification; no Material source file is redistributed.",
    note: "Active and deprecated md.comp tokens with their dsdb deprecation pointers, values resolved through md.sys, and Compose citations computed against conformance/compose-tokens-1.5.0.json. Generated by conformance/scripts/reference-pin.ts --refresh-m3; do not hand-edit.",
    components: {} as Record<string, unknown>,
  };
  for (const component of raw.components) {
    const id = IDS[component.displayName];
    if (!id) continue;
    const active = component.tokens.filter(t => family(t.tokenName) && t.deprecated === null);
    output.components[id] = {
      name: component.displayName, url: PAGES[id], deprecatedCount: component.tokens.filter(t => family(t.tokenName) && t.deprecated !== null).length,
      tokens: active.map(token => ({
        token: token.tokenName, set: token.tokenSetName, value: valueOf(token.values[0]?.payload, sys),
        page: PAGES[id], read: output.read, compose: [...(reverse.get(token.tokenName) ?? [])].sort(),
      })),
    };
  }
  const currentPin = reference.pins.m3 as Pin & { tokens?: number };
  const current = currentPin.file && existsSync(join(root, currentPin.file))
    ? JSON.parse(readFileSync(join(root, currentPin.file), "utf8")) as { components: Record<string, { tokens: { token: string; deprecated: string | null }[] }> }
    : null;
  console.log(`reference-pin: writing NEW pin ${target}`);
  if (current) {
    for (const id of Object.keys(output.components)) {
      const next = (output.components[id] as { tokens: { token: string; deprecated: string | null }[] }).tokens;
      const before = current.components[id]?.tokens ?? [];
      const added = next.filter(t => !before.some(b => b.token === t.token)).length;
      const removed = before.filter(b => !next.some(t => t.token === b.token)).length;
      console.log(`  ${id}: ${before.length} -> ${next.length} active tokens, +${added} -${removed}`);
    }
  }
  await Bun.write(target, JSON.stringify(output, null, 1));
  const digest = createHash("sha256").update(readFileSync(target)).digest("hex");
  console.log(`reference-pin: wrote ${target}`);
  console.log(`reference-pin: next: set pins.m3.file=${target.replace(root + "/", "")} sha256=${digest} in conformance/reference-pins.json`);
}

if (process.argv.includes("--refresh-m3")) {
  await refreshM3(process.argv.slice(2));
}
