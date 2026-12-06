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
    if (v.startsWith("list-item.")) set.add(`menu-item.${v.slice("list-item.".length)}`);
    if (v.startsWith("menu-item.")) set.add(`list-item.${v.slice("menu-item.".length)}`);
    const stateIcon = v.match(/^(selected|unselected|disabled|focused|focus|hovered|hover|pressed)\.icon\.(.+)$/);
    if (stateIcon) set.add(`${stateIcon[1]}.with-icon.icon.${stateIcon[2]}`);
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
  const arg = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const composePath = arg("--compose");
  const sysCache = arg("--sys-cache");
  const coveragePath = arg("--coverage");
  const flutterPath = arg("--flutter");
  if (!composePath || !coveragePath || !flutterPath) throw new Error("--refresh-m3 needs --compose <compose-tokens.json> --coverage <coverage-map.json> --flutter <flutter-tokens.json>: a pin must carry every field the tests check");

  const sys = sysValues(sysCache);
  const raw = JSON.parse(readFileSync(from, "utf8")) as { carbonVersion?: string; components: RawComponent[] };
  const carbon = raw.carbonVersion ?? "unknown";
  const target = join(root, "conformance", `m3-tokens-${carbon}.json`);
  if (existsSync(target)) throw new Error(`${target} already exists: a pin is never overwritten — fetch a newer carbon version or choose a dated name`);

  const composeFiles = (JSON.parse(readFileSync(composePath, "utf8")) as { files: Record<string, Record<string, { value?: unknown }>> }).files;
  const coverage = JSON.parse(readFileSync(coveragePath, "utf8")) as Record<string, Record<string, { unmeasured?: string[] }>>;
  const flutter = JSON.parse(readFileSync(flutterPath, "utf8")) as { files: Record<string, Record<string, unknown>>; mapping: { tokens: Record<string, { targets?: string[]; verdict?: string }> } };
  const flutterValue = new Map<string, unknown>();
  for (const file of Object.values(flutter.files)) for (const [key, value] of Object.entries(file)) flutterValue.set(key, value);
  const composeValue = new Map<string, unknown>();
  for (const [file, tokens] of Object.entries(composeFiles)) for (const [symbol, entry] of Object.entries(tokens)) composeValue.set(`${file.replace(".kt", "")}.${symbol}`, entry?.value);

  const palette: Record<string, string | null> = {};
  for (const [name, entry] of Object.entries(composeFiles["PaletteTokens.kt"] ?? {})) {
    const match = /Color\(red = (\d+), green = (\d+), blue = (\d+)/.exec(String(entry?.value ?? ""));
    palette[name] = match ? `#${[1, 2, 3].map(i => Number(match[i]).toString(16).padStart(2, "0").toUpperCase()).join("")}` : null;
  }
  const scheme = (file: string) => {
    const map = new Map<string, string | null>();
    for (const [role, entry] of Object.entries(composeFiles[file] ?? {})) {
      const paletteName = String(entry?.value ?? "").split(".").pop() ?? "";
      map.set(role.toLowerCase().replace(/[^a-z0-9]/g, ""), palette[paletteName] ?? null);
    }
    return map;
  };
  const light = scheme("ColorLightTokens.kt");
  const dark = scheme("ColorDarkTokens.kt");

  const family = (n: string) => n.startsWith("md.comp.") || n.startsWith("md.outlined-icon-button") || n.startsWith("md.fab.");
  const reverse = new Map<string, Set<string>>();
  for (const component of raw.components) {
    const id = IDS[component.displayName];
    if (!id) continue;
    const active = new Set(component.tokens.filter(t => family(t.tokenName) && t.deprecated === null).map(t => t.tokenName));
    for (const [file, prefixes] of Object.entries(COMPOSE_PREFIXES[component.displayName] ?? {})) {
      for (const symbol of Object.keys(composeFiles[file] ?? {})) {
        const suffix = toSuffix(symbol);
        for (const prefix of prefixes) for (const candidate of candidates(suffix)) {
          const full = `${prefix}.${candidate}`;
          if (active.has(full)) {
            const entry = reverse.get(full) ?? new Set<string>();
            entry.add(`${file.replace(".kt", "")}.${symbol}`);
            reverse.set(full, entry);
          }
        }
      }
    }
  }
  // material measured: the tokens a measured Compose token maps onto
  const measuredByComponent = new Map<string, Set<string>>();
  for (const component of raw.components) {
    const id = IDS[component.displayName];
    if (!id) continue;
    const active = new Set(component.tokens.filter(t => family(t.tokenName) && t.deprecated === null).map(t => t.tokenName));
    const hit = new Set<string>();
    for (const [file, entry] of Object.entries(coverage[id] ?? {})) {
      const prefixes = COMPOSE_PREFIXES[component.displayName]?.[file] ?? [];
      if (!prefixes.length) continue;
      const measured = new Set(Object.keys(composeFiles[file] ?? {}).filter(token => !(entry.unmeasured ?? []).includes(token)));
      for (const token of measured) {
        const suffix = toSuffix(token);
        for (const prefix of prefixes) for (const candidate of candidates(suffix)) {
          const full = `${prefix}.${candidate}`;
          if (active.has(full)) hit.add(full);
        }
      }
    }
    measuredByComponent.set(id, hit);
  }
  const SIZES_SET = new Set(["xsmall", "small", "medium", "large", "xlarge"]);
  const VARIANTS = new Set(["filled", "elevated", "tonal", "outlined", "text", "standard", "connected", "primary", "secondary", "tertiary", "surface", "branded"]);
  const CORNER: Record<string, string | null> = { cornerExtraSmall: "4dp", cornerSmall: "8dp", cornerMedium: "12dp", cornerLarge: "16dp", cornerExtraLarge: "28dp", cornerFull: null };
  const pascal = (value: string) => value.split(/[-_. ]/).filter(Boolean).map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
  const derive = (token: string, tokenSet: string | null) => {
    const suffix = tokenSet && token.startsWith(tokenSet + ".") ? token.slice(tokenSet.length + 1) : token.split(".").slice(2).join(".");
    const parts = suffix.split(".");
    let stateGroup = "enabled"; let toggle = "none";
    for (const part of parts) {
      if (part === "disabled") stateGroup = "disabled";
      else if (["hover", "hovered"].includes(part) && stateGroup === "enabled") stateGroup = "hovered";
      else if (["focus", "focused"].includes(part) && stateGroup === "enabled") stateGroup = "focused";
      else if (part === "pressed" && stateGroup === "enabled") stateGroup = "pressed";
      else if (part === "selected") toggle = "selected";
      else if (part === "unselected") toggle = "unselected";
    }
    const segments = (tokenSet ?? "").split(".").slice(2).filter(Boolean);
    const size = segments.find(part => SIZES_SET.has(part)) ?? null;
    const variant = segments.find(part => VARIANTS.has(part)) ?? null;
    const group = size ? "size" : variant ? "colour" : "common";
    const last = parts[parts.length - 1];
    const kind = last === "color" ? "colour"
      : ["shape", "corner-size"].includes(last) || parts.includes("shape") ? "shape"
      : ["elevation", "shadow-color"].includes(last) ? "elevation"
      : ["font", "weight", "tracking", "line-height", "type", "text-style"].includes(last) || suffix.endsWith("label-text") ? "typography"
      : ["opacity", "multiplier"].includes(last) ? "number"
      : parts.includes("duration") ? "duration"
      : parts.includes("easing") || parts.includes("motion") ? "easing" : "dimension";
    return { suffix, set: { group, name: size ?? variant }, stateGroup, toggle, kind };
  };
  const sameValue = (a: unknown, b: string | null) => {
    if (a === null || a === undefined || b === null) return false;
    const na = String(a).toLowerCase().replace(/[^a-z0-9]/g, "");
    const nb = String(b).toLowerCase().replace(/[^a-z0-9]/g, "");
    return na === nb || na.endsWith(nb) || nb.endsWith(na);
  };
  const output = {
    schema: 2, source: "https://m3.material.io design-system database (dsdb)", carbon, read: args[args.indexOf("--date") + 1] ?? new Date().toISOString().slice(0, 10),
    client: "material-token-reader",
    licence: "M3 reference values are cited to m3.material.io as the specification; only token ids, resolved values and derived fields needed for measurement are kept here, not the site capture.",
    note: "ACTIVE md.comp tokens only, keyed by token id. Derived fields come from the id and value, never from page labels. Implementations carry value+status per token. Deprecated tokens are counted per component and not stored.",
    components: {} as Record<string, unknown>,
  };
  for (const component of raw.components) {
    const id = IDS[component.displayName];
    if (!id) continue;
    const active = component.tokens.filter(t => family(t.tokenName) && t.deprecated === null);
    output.components[id] = {
      name: component.displayName, url: PAGES[id], deprecatedCount: component.tokens.filter(t => family(t.tokenName) && t.deprecated !== null).length,
      tokens: active.map(token => {
        const fields = derive(token.tokenName, token.tokenSetName);
        const value = valueOf(token.values[0]?.payload, sys);
        const payload = token.values[0]?.payload as Record<string, unknown> | undefined;
        const ref = typeof payload?.tokenName === "string" ? payload.tokenName : null;
        let colour: { role: string; light: string | null; dark: string | null } | null = null;
        if (fields.kind === "colour" && ref?.startsWith("md.sys.color.")) {
          const role = ref.slice("md.sys.color.".length).toLowerCase().replace(/[^a-z0-9]/g, "");
          colour = { role: ref, light: light.get(role) ?? null, dark: dark.get(role) ?? null };
        }
        let shape: { corner: string; size: string | null } | null = null;
        if (fields.kind === "shape" && ref?.startsWith("md.sys.shape.")) {
          const corner = pascal(ref.split(".").slice(3).join("."));
          shape = { corner, size: CORNER[corner[0]!.toLowerCase() + corner.slice(1)] ?? null };
        }
        const symbols = [...(reverse.get(token.tokenName) ?? [])].sort();
        const composeSymbol = symbols[0];
        const composeVal = composeSymbol ? composeValue.get(composeSymbol) : null;
        const composeStatus = !composeSymbol ? "no-value" : sameValue(composeVal, value) ? "has-value" : "differs-from-M3";
        let flutterVal: unknown = null; let flutterStatus = "no-value";
        for (const [key, mapping] of Object.entries(flutter.mapping.tokens)) {
          if ((mapping.targets ?? []).includes(token.tokenName)) {
            flutterVal = flutterValue.get(key) ?? null;
            flutterStatus = mapping.verdict === "equal" ? "has-value" : "differs-from-M3";
            break;
          }
        }
        return {
          token: token.tokenName, tokenSet: token.tokenSetName, set: { component: id, ...fields.set },
          stateGroup: fields.stateGroup, toggle: fields.toggle, kind: fields.kind, value, colour, shape,
          page: PAGES[id], read: output.read, compose: symbols,
          implementations: {
            material: { value: null, status: (measuredByComponent.get(id) ?? new Set()).has(token.tokenName) ? "measured" : "no-value" },
            compose: { value: composeVal ?? null, status: composeStatus },
            flutter: { value: flutterVal, status: flutterStatus },
          },
        };
      }),
    };
  }
  const currentPin = reference.pins.m3 as Pin & { tokens?: number };
  const current = currentPin.file && existsSync(join(root, currentPin.file))
    ? JSON.parse(readFileSync(join(root, currentPin.file), "utf8")) as { components: Record<string, { tokens: { token: string }[] }> }
    : null;
  console.log(`reference-pin: writing NEW pin ${target}`);
  if (current) {
    for (const id of Object.keys(output.components)) {
      const next = (output.components[id] as { tokens: { token: string }[] }).tokens;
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
