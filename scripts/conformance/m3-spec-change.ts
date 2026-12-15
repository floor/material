#!/usr/bin/env bun
/**
 * Daily Material Design 3 specification change detector.
 *
 * Fetches live DSDB TOKEN_TABLE JSON payloads from m3.material.io over plain
 * HTTP (no browser), canonicalizes token values (stripping volatile metadata
 * and sorting context-value arrays deterministically), and diffs against the
 * committed all-component snapshot pinned in conformance/reference-pins.json.
 *
 * Modes:
 *   bun run scripts/conformance/m3-spec-change.ts              # check & print summary
 *   bun run scripts/conformance/m3-spec-change.ts --open-issue # silent if equal; opens one `spec-change` issue if different
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SITE = "https://m3.material.io";
const USER_AGENT = "material-spec-change-detector";
const SPEC_CHANGE_LABEL = "spec-change";

/** The 37 M3 component specs pages and their DSDB TOKEN_TABLE IDs. */
export const COMPONENT_TABLE_IDS: Readonly<Record<string, string>> = {
  "app-bars": "3ec622835c7987b5",
  badges: "59a1b3a9a90ca8b3",
  "bottom-sheets": "75e530a1014802b3",
  "button-groups": "082d7fd6e058b011",
  buttons: "1c4257f8804f9478",
  cards: "100ebfb4332adab1",
  carousel: "43a124d2adc8a2ef",
  checkbox: "31f16b44fe03b0c0",
  chips: "484a63be03b01a17",
  "date-pickers": "01c5310367774eb8",
  dialogs: "0b1e39a67d5bafdc",
  divider: "77f7657eb270e53d",
  "extended-fab": "36500f77b86d20a5",
  "fab-menu": "1a076cec8bc202c2",
  "floating-action-button": "41587918e51cca98",
  "icon-buttons": "0fe2282006ae098b",
  lists: "6c818a16475113bd",
  "loading-indicator": "68895be451a51c31",
  menus: "385a28e5d3bb3dd0",
  "navigation-bar": "52865380210a9b69",
  "navigation-drawer": "376969f91547be8e",
  "navigation-rail": "5b55bd7cc1ea6e29",
  "progress-indicators": "6f51f7ab7775a392",
  "radio-button": "6acb269a58d5f93f",
  "scroll-fields": "42f95ef205743188",
  search: "07341534518f78d0",
  "segmented-buttons": "67e2613d87ca6f98",
  "side-sheets": "06c2c925cf96adca",
  sliders: "0045edb815f2325e",
  snackbar: "346ae12a744b45dd",
  "split-button": "624e8f2da4007fc8",
  switch: "33b1b2925d9ff561",
  tabs: "6039f0080a95df1e",
  "text-fields": "60990dd98dea0998",
  "time-pickers": "39f4b152dd9bd292",
  toolbars: "2956a7939bf0879c",
  tooltips: "37697297db0555a6",
};

const VOLATILE_VALUE_KEYS = new Set([
  "name",
  "revisionId",
  "revisionCreateTime",
  "state",
  "createTime",
  "specificityScore",
  "contextualReferenceTrees",
]);

export interface DsdbToken {
  name: string;
  tokenName?: string;
  state?: string;
  tokenValueType?: string;
  deprecationMessage?: { message?: string } | null;
}

export interface DsdbValue {
  name?: string;
  contextTags?: string[];
  tokenName?: string;
  colorAndOpacity?: { baseTokenName?: string; opacity?: number };
  length?: { value?: number; unit?: string };
  opacity?: number;
  [key: string]: unknown;
}

export interface DsdbSystem {
  tokens?: DsdbToken[];
  values?: DsdbValue[];
}

export interface LiveTokenRecord {
  token: string;
  active: boolean;
  deprecated: boolean;
  value: string | null;
  canonicalValues: string;
}

export interface PinnedTokenEntry {
  token: string;
  value: string | null;
}

export interface ComponentDiff {
  component: string;
  added: { token: string; value: string | null }[];
  removed: { token: string; value: string | null }[];
  changed: { token: string; before: string | null; after: string | null }[];
}

export interface SpecChangeReport {
  carbonVersion: string;
  components: ComponentDiff[];
  totals: { added: number; removed: number; changed: number };
  digest: string;
}

/** Recursively sort object keys so JSON serialization is deterministic. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(",")}}`;
}

/** Strip volatile DSDB metadata and sort context-value entries canonically. */
export function canonicalizeValues(values: readonly DsdbValue[]): DsdbValue[] {
  return values
    .map((entry) => {
      const cleaned: DsdbValue = {};
      for (const [k, v] of Object.entries(entry)) {
        if (VOLATILE_VALUE_KEYS.has(k)) continue;
        cleaned[k] = k === "contextTags" && Array.isArray(v) ? [...v].sort() : v;
      }
      return cleaned;
    })
    .sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b)));
}

/** Resolve the default-context value string in the pinned snapshot's format. */
export function resolveDefaultValue(values: readonly DsdbValue[]): string | null {
  if (!values.length) return null;
  const canonical = canonicalizeValues(values);
  const chosen = canonical.find((v) => !v.contextTags || v.contextTags.length === 0) ?? canonical[0]!;
  if (typeof chosen.tokenName === "string") return chosen.tokenName;
  if (chosen.colorAndOpacity && typeof chosen.colorAndOpacity.baseTokenName === "string") {
    return chosen.colorAndOpacity.baseTokenName;
  }
  if (chosen.length && typeof chosen.length.value === "number") {
    if (chosen.length.unit === "DIPS") return `${chosen.length.value}dp`;
    if (chosen.length.unit === "PERCENT") return `${chosen.length.value}%`;
    return String(chosen.length.value);
  }
  if (typeof chosen.opacity === "number") return String(chosen.opacity);
  return null;
}

/** Extract canonical `md.comp.*` token records from a DSDB `system` object. */
export function extractLiveTokens(system: DsdbSystem): Map<string, LiveTokenRecord> {
  const valuesByTokenId = new Map<string, DsdbValue[]>();
  for (const val of system.values ?? []) {
    const name = val.name ?? "";
    const tokMarker = "/tokens/";
    const valMarker = "/values/";
    const tIdx = name.indexOf(tokMarker);
    const vIdx = name.indexOf(valMarker);
    if (tIdx === -1 || vIdx === -1 || vIdx < tIdx) continue;
    const tokenId = name.slice(tIdx + tokMarker.length, vIdx);
    const list = valuesByTokenId.get(tokenId) ?? [];
    list.push(val);
    valuesByTokenId.set(tokenId, list);
  }

  const records = new Map<string, LiveTokenRecord>();
  for (const tok of system.tokens ?? []) {
    const tokenName = tok.tokenName;
    if (typeof tokenName !== "string" || !tokenName.startsWith("md.comp.")) continue;
    const idx = tok.name.lastIndexOf("/tokens/");
    const tokenId = idx === -1 ? "" : tok.name.slice(idx + "/tokens/".length);
    const vals = canonicalizeValues(valuesByTokenId.get(tokenId) ?? []);
    const active = tok.state === "ACTIVE";
    const deprecated = Boolean(tok.deprecationMessage && typeof tok.deprecationMessage === "object");
    records.set(tokenName, {
      token: tokenName,
      active,
      deprecated,
      value: resolveDefaultValue(vals),
      canonicalValues: canonicalJson(vals),
    });
  }
  return records;
}

/**
 * Diff live DSDB tokens per component against the pinned snapshot.
 *
 * - `added`: active, non-deprecated `md.comp.*` key present live but absent from pinned.
 * - `removed`: key present in pinned but no longer active in live DSDB.
 * - `changed`: key active in both whose resolved default value changed (when pinned has a value).
 */
export function diffAgainstPinned(
  carbonVersion: string,
  pinnedByComponent: Readonly<Record<string, readonly PinnedTokenEntry[]>>,
  liveByComponent: Readonly<Record<string, ReadonlyMap<string, LiveTokenRecord>>>,
): SpecChangeReport {
  const components: ComponentDiff[] = [];
  let addedTotal = 0;
  let removedTotal = 0;
  let changedTotal = 0;

  for (const slug of Object.keys(pinnedByComponent).sort()) {
    const pinnedEntries = pinnedByComponent[slug] ?? [];
    const liveMap = liveByComponent[slug] ?? new Map<string, LiveTokenRecord>();
    const pinnedMap = new Map<string, string | null>(pinnedEntries.map((e) => [e.token, e.value ?? null]));

    const added: { token: string; value: string | null }[] = [];
    const removed: { token: string; value: string | null }[] = [];
    const changed: { token: string; before: string | null; after: string | null }[] = [];

    for (const [token, rec] of [...liveMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (rec.active && !rec.deprecated && !pinnedMap.has(token)) {
        added.push({ token, value: rec.value });
      }
    }

    for (const [token, pinnedValue] of [...pinnedMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const live = liveMap.get(token);
      if (!live || !live.active) {
        removed.push({ token, value: pinnedValue });
        continue;
      }
      // A unit-only DSDB length has no numeric magnitude: the old export wrote
      // a Python-repr placeholder for it and the extractor resolves it as null.
      // Both mean unresolved; every other null-to-value or value-to-null change
      // is a real diff the detector must report.
      const comparableValue = (value: string | null): string | null =>
        value === null || /^\{'unit': 'DIPS'\}$/.test(value) ? null : value;
      if (comparableValue(pinnedValue) !== comparableValue(live.value)) {
        changed.push({ token, before: pinnedValue, after: live.value });
      }
    }

    if (added.length || removed.length || changed.length) {
      components.push({ component: slug, added, removed, changed });
      addedTotal += added.length;
      removedTotal += removed.length;
      changedTotal += changed.length;
    }
  }

  const digest = createHash("sha256")
    .update(canonicalJson(components))
    .digest("hex")
    .slice(0, 16);

  return {
    carbonVersion,
    components,
    totals: { added: addedTotal, removed: removedTotal, changed: changedTotal },
    digest,
  };
}

export function formatIssueTitle(report: SpecChangeReport): string {
  const { added, removed, changed } = report.totals;
  return `M3 spec change (${report.carbonVersion}): +${added} / -${removed} / ~${changed}`;
}

export function formatIssueBody(report: SpecChangeReport): string {
  const { added, removed, changed } = report.totals;
  const lines: string[] = [
    `<!-- m3-spec-change-digest:${report.digest} -->`,
    `Live \`m3.material.io\` DSDB (\`carbonVersion: ${report.carbonVersion}\`) differs from the pinned snapshot in \`conformance/reference-pins.json\`.`,
    "",
    `- **Added active tokens:** ${added}`,
    `- **Removed tokens:** ${removed}`,
    `- **Changed values:** ${changed}`,
    `- **Components affected:** ${report.components.length}`,
    "",
  ];

  for (const comp of report.components) {
    lines.push(`### \`${comp.component}\` (+${comp.added.length} / -${comp.removed.length} / ~${comp.changed.length})`);
    if (comp.added.length) {
      lines.push("", "**Added:**");
      for (const item of comp.added) lines.push(`- \`${item.token}\` = \`${item.value ?? "null"}\``);
    }
    if (comp.removed.length) {
      lines.push("", "**Removed:**");
      for (const item of comp.removed) lines.push(`- \`${item.token}\` (was \`${item.value ?? "null"}\`)`);
    }
    if (comp.changed.length) {
      lines.push("", "**Changed:**");
      for (const item of comp.changed) lines.push(`- \`${item.token}\`: \`${item.before ?? "null"}\` → \`${item.after ?? "null"}\``);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function hasMatchingOpenIssue(issues: readonly { body?: string | null }[], digest: string): boolean {
  const marker = `<!-- m3-spec-change-digest:${digest} -->`;
  return issues.some((issue) => typeof issue.body === "string" && issue.body.includes(marker));
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

export async function readLiveCarbonVersion(): Promise<string> {
  const html = await fetchText(`${SITE}/components/app-bars/specs`);
  const scriptMatch = html.match(/src="(\/static\/angular\/main\.[^"]+\.js)"/);
  if (!scriptMatch) throw new Error("Could not locate main.<hash>.js bundle on m3.material.io");
  const bundle = await fetchText(`${SITE}${scriptMatch[1]}`);
  const carbonMatch = bundle.match(/carbonVersion\s*:\s*"([^"]+)"/);
  if (!carbonMatch) throw new Error("Could not locate carbonVersion in m3.material.io bundle");
  return carbonMatch[1]!;
}

export async function fetchAllLiveTables(carbonVersion: string): Promise<Record<string, Map<string, LiveTokenRecord>>> {
  const out: Record<string, Map<string, LiveTokenRecord>> = {};
  const entries = Object.entries(COMPONENT_TABLE_IDS).sort(([a], [b]) => a.localeCompare(b));
  for (const [slug, tableId] of entries) {
    const url = `${SITE}/_dsm/data/dsdb-m3/${carbonVersion}/TOKEN_TABLE.${tableId}.json`;
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
    const payload = (await res.json()) as { system?: DsdbSystem };
    if (!payload.system) throw new Error(`Missing system object in ${url}`);
    out[slug] = extractLiveTokens(payload.system);
  }
  return out;
}

async function ensureLabelAndOpenIssue(report: SpecChangeReport): Promise<void> {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required for --open-issue");

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
    "Content-Type": "application/json",
  };

  // Ensure the `spec-change` label exists (422 means it already exists).
  const labelRes = await fetch(`https://api.github.com/repos/${repo}/labels`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: SPEC_CHANGE_LABEL,
      color: "1D76DB",
      description: "Upstream Material Design 3 token specification change",
    }),
  });
  if (!labelRes.ok && labelRes.status !== 422) {
    throw new Error(`Failed ensuring label ${SPEC_CHANGE_LABEL}: HTTP ${labelRes.status}`);
  }

  // Check open issues with label `spec-change` to avoid duplicates.
  const listRes = await fetch(
    `https://api.github.com/repos/${repo}/issues?state=open&labels=${encodeURIComponent(SPEC_CHANGE_LABEL)}&per_page=100`,
    { headers },
  );
  if (!listRes.ok) throw new Error(`Failed listing issues: HTTP ${listRes.status}`);
  const openIssues = (await listRes.json()) as { body?: string | null; number: number }[];
  if (hasMatchingOpenIssue(openIssues, report.digest)) {
    console.log(`spec-change issue for digest ${report.digest} is already open; skipping.`);
    return;
  }

  const createRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: formatIssueTitle(report),
      body: formatIssueBody(report),
      labels: [SPEC_CHANGE_LABEL],
    }),
  });
  if (!createRes.ok) throw new Error(`Failed opening issue: HTTP ${createRes.status}`);
  const created = (await createRes.json()) as { html_url?: string };
  console.log(`Opened spec-change issue: ${created.html_url ?? "(created)"}`);
}

if (import.meta.main) {
  const openIssue = process.argv.includes("--open-issue");
  const repoRoot = resolve(import.meta.dir, "../..");
  const pins = JSON.parse(readFileSync(resolve(repoRoot, "conformance/reference-pins.json"), "utf8")) as {
    pins: { m3AllComponents: { file: string } };
  };
  const snapshot = JSON.parse(readFileSync(resolve(repoRoot, pins.pins.m3AllComponents.file), "utf8")) as {
    components: Record<string, { tokens: PinnedTokenEntry[] }>;
  };
  const pinnedByComponent: Record<string, PinnedTokenEntry[]> = {};
  for (const [slug, comp] of Object.entries(snapshot.components)) {
    pinnedByComponent[slug] = comp.tokens;
  }

  const carbonVersion = await readLiveCarbonVersion();
  const liveByComponent = await fetchAllLiveTables(carbonVersion);
  const report = diffAgainstPinned(carbonVersion, pinnedByComponent, liveByComponent);

  if (report.components.length === 0) {
    console.log(`m3-spec-change: clean at ${carbonVersion} (0 added, 0 removed, 0 changed).`);
    process.exit(0);
  }

  console.log(formatIssueTitle(report));
  if (openIssue) {
    await ensureLabelAndOpenIssue(report);
  } else {
    console.log(formatIssueBody(report));
  }
}
