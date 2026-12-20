#!/usr/bin/env bun
/**
 * Flake tracker for nightly CI and pw-compare workflow runs.
 *
 * Reads per-check verdicts from Playwright JSON reports, Playwright JUnit XML
 * reports, or pw-compare tables (`pairs.tsv` / markdown), compares them with
 * the previous completed run of the same workflow, and reports every check
 * whose verdict changed while neither its spec, its script, nor `src/` changed
 * between the two heads.
 *
 * Reporting only: no retries, no auto-skip. Writes a job summary table and
 * maintains one open `flaky` issue that it updates in place.
 */

import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const USER_AGENT = "material-flake-tracker";
const FLAKY_LABEL = "flaky";
const ROLLING_MARKER = "<!-- flake-tracker:rolling -->";
const STATE_PREFIX = "<!-- flake-tracker-state:";
const STATE_SUFFIX = " -->";

export type CheckVerdict = "passed" | "failed" | "skipped" | "timedOut" | "interrupted" | "unknown";

export interface CheckRecord {
  id: string;
  name: string;
  project: string;
  specPath?: string;
  scriptPath?: string;
  verdict: CheckVerdict;
  detail?: string;
}

export interface FlakeEntry {
  id: string;
  name: string;
  project: string;
  previousVerdict: CheckVerdict;
  currentVerdict: CheckVerdict;
  specPath?: string;
  scriptPath?: string;
  detail?: string;
}

export interface FlakeComparisonResult {
  comparedCount: number;
  changedVerdictCount: number;
  srcChanged: boolean;
  excludedBySrcCount: number;
  excludedBySpecCount: number;
  excludedByScriptCount: number;
  flakes: FlakeEntry[];
}

export interface RunComparisonMeta {
  workflowLabel: string;
  repository: string;
  currentRunId: number;
  currentRunUrl: string;
  currentHeadSha: string;
  previousRunId: number;
  previousRunUrl: string;
  previousHeadSha: string;
  comparedAt: string;
}

export interface FlakeHistoryRow {
  id: string;
  name: string;
  project: string;
  occurrences: number;
  lastTransition: string;
  workflowLabel: string;
  lastSeenAt: string;
  lastRunId: number;
  lastRunUrl: string;
  specPath?: string;
  scriptPath?: string;
}

export interface WorkflowRunSummary {
  id: number;
  status: string;
  conclusion: string | null;
  event: string;
  head_sha: string;
  created_at: string;
  html_url: string;
  name?: string;
  workflow_id?: number;
  path?: string;
}

const stripAnsi = (text: string): string => text.replace(/\x1b\[[0-9;]*m/g, "");

const firstLine = (text: string | undefined, maxLen = 160): string | undefined => {
  if (!text) return undefined;
  const line = stripAnsi(text)
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean);
  return line ? line.slice(0, maxLen) : undefined;
};

const normalizeRepoPath = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!cleaned) return undefined;
  if (cleaned.startsWith("browser-checks/")) return cleaned;
  if (cleaned.endsWith(".pw.ts")) return `browser-checks/${cleaned}`;
  return cleaned;
};

const inferScriptPath = (specPath: string | undefined): string | undefined => {
  if (!specPath || !specPath.endsWith(".pw.ts")) return undefined;
  const stem = basename(specPath, ".pw.ts");
  return stem ? `scripts/check-${stem}.ts` : undefined;
};

const normalizeVerdict = (raw: string | undefined): CheckVerdict => {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "passed" || value === "expected" || value === "pass") return "passed";
  if (value === "timedout" || value === "timed_out" || value === "timeout") return "timedOut";
  if (value === "interrupted") return "interrupted";
  if (value === "failed" || value === "unexpected" || value === "fail" || value === "error") return "failed";
  if (value === "skipped" || value === "skip") return "skipped";
  return "unknown";
};

const aggregateStatuses = (statuses: readonly string[]): CheckVerdict => {
  const normalized = statuses.map(normalizeVerdict);
  if (normalized.includes("timedOut")) return "timedOut";
  if (normalized.includes("interrupted")) return "interrupted";
  if (normalized.includes("failed")) return "failed";
  if (normalized.includes("passed")) return "passed";
  if (normalized.length > 0 && normalized.every((s) => s === "skipped")) return "skipped";
  return "unknown";
};

interface PwJsonResult {
  status?: string;
  error?: { message?: string };
}

interface PwJsonTest {
  projectName?: string;
  status?: string;
  results?: PwJsonResult[];
}

interface PwJsonSpec {
  title?: string;
  file?: string;
  tests?: PwJsonTest[];
}

interface PwJsonSuite {
  title?: string;
  file?: string;
  suites?: PwJsonSuite[];
  specs?: PwJsonSpec[];
}

/** Parse a Playwright JSON reporter document into normalized CheckRecords. */
export function parsePlaywrightJson(input: unknown): CheckRecord[] {
  if (!input || typeof input !== "object") return [];
  const root = input as { suites?: PwJsonSuite[] };
  if (!Array.isArray(root.suites)) return [];

  const records: CheckRecord[] = [];

  const walk = (suite: PwJsonSuite, inheritedFile: string | undefined, ancestors: string[]): void => {
    const file = suite.file || inheritedFile;
    const suiteTitle = suite.title?.trim() ?? "";
    const isFileTitle = Boolean(suiteTitle && file && (suiteTitle === file || suiteTitle === basename(file)));
    const nextAncestors = suiteTitle && !isFileTitle ? [...ancestors, suiteTitle] : ancestors;

    for (const spec of suite.specs ?? []) {
      const specFile = normalizeRepoPath(spec.file || file);
      const scriptPath = inferScriptPath(specFile);
      const specTitle = spec.title?.trim() ?? "";
      const name = [...nextAncestors, specTitle].filter(Boolean).join(" > ") || specFile || "unnamed";

      for (const test of spec.tests ?? []) {
        const project = test.projectName?.trim() || "default";
        const lastResult = test.results?.[test.results.length - 1];
        const verdict = lastResult?.status ? normalizeVerdict(lastResult.status) : normalizeVerdict(test.status);
        const detail = verdict === "passed" || verdict === "skipped" ? undefined : firstLine(lastResult?.error?.message);
        const prefix = specFile ?? (file || "spec");
        const record: CheckRecord = {
          id: `${prefix} :: ${name} [${project}]`,
          name,
          project,
          ...(specFile ? { specPath: specFile } : {}),
          ...(scriptPath ? { scriptPath } : {}),
          verdict,
          ...(detail ? { detail } : {}),
        };
        records.push(record);
      }
    }

    for (const child of suite.suites ?? []) {
      walk(child, file, nextAncestors);
    }
  };

  for (const suite of root.suites) {
    walk(suite, suite.file, []);
  }

  return records;
}

const unescapeXml = (text: string): string =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const parseXmlAttributes = (attrText: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  for (const match of attrText.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[match[1]!] = unescapeXml(match[2] ?? match[3] ?? "");
  }
  return attrs;
};

/** Parse a Playwright JUnit XML report into normalized CheckRecords. */
export function parsePlaywrightJunit(xml: string): CheckRecord[] {
  const records: CheckRecord[] = [];
  const suiteRegex = /<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g;

  for (const suiteMatch of xml.matchAll(suiteRegex)) {
    const suiteAttrs = parseXmlAttributes(suiteMatch[1] ?? "");
    const suiteBody = suiteMatch[2] ?? "";
    const suiteName = suiteAttrs.name ?? "";
    const suiteHost = suiteAttrs.hostname ?? "";

    const caseRegex = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
    for (const caseMatch of suiteBody.matchAll(caseRegex)) {
      const attrs = parseXmlAttributes(caseMatch[1] ?? "");
      const body = caseMatch[2] ?? "";
      const rawName = attrs.name ?? "unnamed";
      const classname = attrs.classname || suiteName;

      // Project can come from `[project]` prefix in name or suite hostname.
      const projectPrefix = rawName.match(/^\[([^\]]+)\]\s*(?:›|>)?\s*(.*)$/);
      const project = projectPrefix?.[1]?.trim() || suiteHost.trim() || "default";
      const name = (projectPrefix?.[2] ?? rawName).trim() || rawName;

      const specCandidate = classname.endsWith(".pw.ts")
        ? classname
        : suiteName.endsWith(".pw.ts")
          ? suiteName
          : undefined;
      const specPath = normalizeRepoPath(specCandidate);
      const scriptPath = inferScriptPath(specPath);

      let verdict: CheckVerdict = "passed";
      let detail: string | undefined;

      const failureMatch = body.match(/<(?:failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:failure|error)>)/);
      if (failureMatch) {
        const failAttrs = parseXmlAttributes(failureMatch[1] ?? "");
        const failBody = unescapeXml(failureMatch[2] ?? "");
        const message = firstLine(failAttrs.message) ?? firstLine(failBody);
        verdict = /timeout|timed\s*out/i.test(`${failAttrs.message ?? ""} ${failBody}`) ? "timedOut" : "failed";
        detail = message;
      } else if (/<skipped\b/.test(body)) {
        verdict = "skipped";
      }

      const prefix = specPath ?? (classname || "junit");
      records.push({
        id: `${prefix} :: ${name} [${project}]`,
        name,
        project,
        ...(specPath ? { specPath } : {}),
        ...(scriptPath ? { scriptPath } : {}),
        verdict,
        ...(detail ? { detail } : {}),
      });
    }
  }

  return records;
}

const ENGINES = ["chromium", "firefox", "webkit"] as const;

const emitCompareRow = (
  records: CheckRecord[],
  name: string,
  scriptVal: string,
  engineVals: readonly [string, string, string],
  outcome: string,
): void => {
  const specPath = `browser-checks/${name}.pw.ts`;
  const scriptPath = `scripts/check-${name}.ts`;
  const detail = outcome && outcome !== "equal" ? firstLine(outcome) : undefined;

  const scriptVerdict = normalizeVerdict(scriptVal.replace(/^script=/, ""));
  records.push({
    id: `${name} [script]`,
    name,
    project: "script",
    specPath,
    scriptPath,
    verdict: scriptVerdict,
    ...(scriptVerdict !== "passed" && scriptVerdict !== "skipped" && detail ? { detail } : {}),
  });

  for (let i = 0; i < ENGINES.length; i++) {
    const engine = ENGINES[i]!;
    const raw = engineVals[i]!.replace(new RegExp(`^${engine}=`), "").trim();
    if (!raw || raw === "-") continue;
    const verdict = aggregateStatuses(raw.split(",").map((part) => part.trim()).filter(Boolean));
    records.push({
      id: `${name} [${engine}]`,
      name,
      project: engine,
      specPath,
      scriptPath,
      verdict,
      ...(verdict !== "passed" && verdict !== "skipped" && detail ? { detail } : {}),
    });
  }
};

/** Parse pw-compare `pairs.tsv` / `lines.txt` OR its markdown compare table. */
export function parseCompareTable(text: string): CheckRecord[] {
  const records: CheckRecord[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("PAIR\t")) {
      const cols = line.split("\t");
      if (cols.length < 8) continue;
      const [, name, scriptCol, chromiumCol, firefoxCol, webkitCol, , ...rest] = cols;
      if (!name) continue;
      emitCompareRow(
        records,
        name,
        scriptCol ?? "",
        [chromiumCol ?? "-", firefoxCol ?? "-", webkitCol ?? "-"],
        rest.join("\t"),
      );
      continue;
    }

    // Markdown compare table row: | check | script | chromium | firefox | webkit | seconds | result |
    if (line.startsWith("|") && line.endsWith("|")) {
      const cells = line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.replace(/\\\|/g, "|").replace(/&lt;/g, "<").trim());
      if (cells.length !== 7) continue;
      const [name, scriptCol, chromiumCol, firefoxCol, webkitCol, , outcome] = cells;
      if (!name || name === "check" || /^-+$/.test(name)) continue;
      emitCompareRow(
        records,
        name,
        scriptCol ?? "",
        [chromiumCol ?? "-", firefoxCol ?? "-", webkitCol ?? "-"],
        outcome ?? "",
      );
    }
  }

  return records;
}

const candidateSpecPaths = (record: CheckRecord): string[] => {
  const paths = new Set<string>();
  if (record.specPath) {
    paths.add(record.specPath);
    if (record.specPath.startsWith("browser-checks/") && !record.specPath.startsWith("browser-checks/on-demand/")) {
      const file = record.specPath.slice("browser-checks/".length);
      paths.add(`browser-checks/on-demand/${file}`);
    }
  }
  return [...paths];
};

/**
 * Compare two runs' normalized check verdicts and list every check whose
 * verdict changed while neither its spec, its script, nor `src/` changed.
 */
export function diffVerdicts(
  previous: readonly CheckRecord[],
  current: readonly CheckRecord[],
  changedFiles: readonly string[],
): FlakeComparisonResult {
  const normalizedChanged = new Set(changedFiles.map((file) => file.replace(/\\/g, "/").replace(/^\.\//, "")));
  const srcChanged = [...normalizedChanged].some((file) => file === "src" || file.startsWith("src/"));

  const prevById = new Map<string, CheckRecord>();
  for (const record of previous) prevById.set(record.id, record);

  const currById = new Map<string, CheckRecord>();
  for (const record of current) currById.set(record.id, record);

  let comparedCount = 0;
  let changedVerdictCount = 0;
  let excludedBySrcCount = 0;
  let excludedBySpecCount = 0;
  let excludedByScriptCount = 0;
  const flakes: FlakeEntry[] = [];

  for (const [id, curr] of currById) {
    const prev = prevById.get(id);
    if (!prev) continue;
    comparedCount++;
    if (prev.verdict === curr.verdict) continue;
    changedVerdictCount++;

    if (srcChanged) {
      excludedBySrcCount++;
      continue;
    }

    const specPaths = new Set([...candidateSpecPaths(prev), ...candidateSpecPaths(curr)]);
    if ([...specPaths].some((path) => normalizedChanged.has(path))) {
      excludedBySpecCount++;
      continue;
    }

    const scriptPaths = new Set([prev.scriptPath, curr.scriptPath].filter((p): p is string => Boolean(p)));
    if ([...scriptPaths].some((path) => normalizedChanged.has(path))) {
      excludedByScriptCount++;
      continue;
    }

    flakes.push({
      id,
      name: curr.name,
      project: curr.project,
      previousVerdict: prev.verdict,
      currentVerdict: curr.verdict,
      ...(curr.specPath ? { specPath: curr.specPath } : {}),
      ...(curr.scriptPath ? { scriptPath: curr.scriptPath } : {}),
      ...(curr.detail ? { detail: curr.detail } : prev.detail ? { detail: prev.detail } : {}),
    });
  }

  flakes.sort((a, b) => a.id.localeCompare(b.id));

  return {
    comparedCount,
    changedVerdictCount,
    srcChanged,
    excludedBySrcCount,
    excludedBySpecCount,
    excludedByScriptCount,
    flakes,
  };
}

/** Select the immediate previous completed non-cancelled/non-skipped run. */
export function selectPreviousRun(
  runs: readonly WorkflowRunSummary[],
  current: WorkflowRunSummary,
  options: { matchEvent?: boolean } = {},
): WorkflowRunSummary | null {
  const currentTime = Date.parse(current.created_at);
  const candidates = runs
    .filter((run) => {
      if (run.id === current.id) return false;
      if (run.status !== "completed") return false;
      if (run.conclusion === "cancelled" || run.conclusion === "skipped") return false;
      if (options.matchEvent && run.event !== current.event) return false;
      const runTime = Date.parse(run.created_at);
      if (Number.isFinite(currentTime) && Number.isFinite(runTime) && runTime >= currentTime) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return candidates[0] ?? null;
}

const escapeCell = (value: string): string => value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const shortSha = (sha: string): string => sha.slice(0, 7);

/** Format the GitHub Actions job summary markdown. */
export function formatJobSummary(result: FlakeComparisonResult, meta: RunComparisonMeta): string {
  const lines = [
    `## Flake tracker — ${meta.workflowLabel}`,
    "",
    `- **Current run:** [#${meta.currentRunId}](${meta.currentRunUrl}) (\`${shortSha(meta.currentHeadSha)}\`)`,
    `- **Previous run:** [#${meta.previousRunId}](${meta.previousRunUrl}) (\`${shortSha(meta.previousHeadSha)}\`)`,
    `- **Checks compared:** ${result.comparedCount}`,
    `- **Verdict changes:** ${result.changedVerdictCount} (flakes: **${result.flakes.length}**; excluded by \`src/\`: ${result.excludedBySrcCount}, spec: ${result.excludedBySpecCount}, script: ${result.excludedByScriptCount})`,
    "",
  ];

  if (result.flakes.length === 0) {
    lines.push(
      result.srcChanged
        ? "No flakes reported (`src/` changed between the two heads)."
        : "No flakes detected between these two runs.",
    );
    return lines.join("\n");
  }

  lines.push("| Check | Project | Previous | Current | Spec | Script | Detail |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const flake of result.flakes) {
    lines.push(
      `| ${escapeCell(flake.name)} | ${escapeCell(flake.project)} | ${flake.previousVerdict} | ${flake.currentVerdict} | ${flake.specPath ? `\`${flake.specPath}\`` : "-"} | ${flake.scriptPath ? `\`${flake.scriptPath}\`` : "-"} | ${escapeCell(flake.detail ?? "-")} |`,
    );
  }
  return lines.join("\n");
}

/** Parse persisted flake history rows from an existing rolling issue body. */
export function parseFlakeIssueHistory(body: string): FlakeHistoryRow[] {
  const start = body.indexOf(STATE_PREFIX);
  if (start === -1) return [];
  const end = body.indexOf(STATE_SUFFIX, start + STATE_PREFIX.length);
  if (end === -1) return [];
  const raw = body.slice(start + STATE_PREFIX.length, end).trim();
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as FlakeHistoryRow[]) : [];
  } catch {
    return [];
  }
}

/** Merge newly observed flakes into the rolling history without duplicating checks. */
export function mergeFlakeHistory(
  existing: readonly FlakeHistoryRow[],
  incoming: readonly FlakeEntry[],
  meta: RunComparisonMeta,
): FlakeHistoryRow[] {
  const byId = new Map<string, FlakeHistoryRow>();
  for (const row of existing) byId.set(row.id, { ...row });

  for (const flake of incoming) {
    const prev = byId.get(flake.id);
    const transition = `${flake.previousVerdict} -> ${flake.currentVerdict}`;
    if (prev) {
      byId.set(flake.id, {
        ...prev,
        occurrences: prev.occurrences + 1,
        lastTransition: transition,
        workflowLabel: meta.workflowLabel,
        lastSeenAt: meta.comparedAt,
        lastRunId: meta.currentRunId,
        lastRunUrl: meta.currentRunUrl,
        ...(flake.specPath ? { specPath: flake.specPath } : {}),
        ...(flake.scriptPath ? { scriptPath: flake.scriptPath } : {}),
      });
    } else {
      byId.set(flake.id, {
        id: flake.id,
        name: flake.name,
        project: flake.project,
        occurrences: 1,
        lastTransition: transition,
        workflowLabel: meta.workflowLabel,
        lastSeenAt: meta.comparedAt,
        lastRunId: meta.currentRunId,
        lastRunUrl: meta.currentRunUrl,
        ...(flake.specPath ? { specPath: flake.specPath } : {}),
        ...(flake.scriptPath ? { scriptPath: flake.scriptPath } : {}),
      });
    }
  }

  return [...byId.values()].sort((a, b) => b.occurrences - a.occurrences || a.id.localeCompare(b.id));
}

/** Format the single rolling `flaky` issue body. */
export function formatFlakeIssueBody(
  history: readonly FlakeHistoryRow[],
  latest: FlakeComparisonResult,
  meta: RunComparisonMeta,
): string {
  const lines = [
    ROLLING_MARKER,
    "Rolling report of checks whose verdict changed between consecutive workflow runs while neither their spec, their script, nor `src/` changed between the two heads.",
    "",
    "This workflow only reports flakes. It does not add retries or auto-skip checks.",
    "",
    `- **Last checked:** ${meta.comparedAt}`,
    `- **Latest comparison:** ${meta.workflowLabel} ([#${meta.previousRunId}](${meta.previousRunUrl}) \`${shortSha(meta.previousHeadSha)}\` -> [#${meta.currentRunId}](${meta.currentRunUrl}) \`${shortSha(meta.currentHeadSha)}\`)`,
    `- **Flakes in latest comparison:** ${latest.flakes.length}`,
    "",
    "### Tracked flaky checks",
    "",
    "| Check | Project | Count | Last transition | Workflow | Last run |",
    "| --- | --- | --- | --- | --- | --- |",
  ];

  for (const row of history) {
    lines.push(
      `| ${escapeCell(row.name)} | ${escapeCell(row.project)} | ${row.occurrences} | \`${row.lastTransition}\` | ${escapeCell(row.workflowLabel)} | [#${row.lastRunId}](${row.lastRunUrl}) (${row.lastSeenAt.slice(0, 10)}) |`,
    );
  }

  if (latest.flakes.length > 0) {
    lines.push("", "### Latest run flips", "");
    lines.push("| Check | Project | Previous | Current | Detail |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const flake of latest.flakes) {
      lines.push(
        `| ${escapeCell(flake.name)} | ${escapeCell(flake.project)} | ${flake.previousVerdict} | ${flake.currentVerdict} | ${escapeCell(flake.detail ?? "-")} |`,
      );
    }
  }

  lines.push("", `${STATE_PREFIX}${JSON.stringify(history)}${STATE_SUFFIX}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// GitHub Actions runtime
// ---------------------------------------------------------------------------

interface GhArtifact {
  id: number;
  name: string;
  expired: boolean;
  archive_download_url: string;
}

const ghHeaders = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": USER_AGENT,
});

async function ghJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...ghHeaders(token), ...(init?.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub API ${res.status} for ${url}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

const isCandidateArtifact = (name: string): boolean =>
  name === "results" ||
  name.startsWith("lines-") ||
  /playwright|junit|verdict|report|browser-comparisons/i.test(name);

const collectFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
};

async function readRunVerdicts(repo: string, runId: number, token: string): Promise<CheckRecord[]> {
  const data = await ghJson<{ artifacts: GhArtifact[] }>(
    `https://api.github.com/repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`,
    token,
  );
  const candidates = data.artifacts.filter((a) => !a.expired && isCandidateArtifact(a.name));
  // Prefer `results` over individual `lines-*` shards when present.
  const hasResults = candidates.some((a) => a.name === "results");
  const selected = hasResults ? candidates.filter((a) => !a.name.startsWith("lines-")) : candidates;

  if (selected.length === 0) return [];

  const workDir = mkdtempSync(join(tmpdir(), `flake-tracker-${runId}-`));
  const merged = new Map<string, CheckRecord>();

  try {
    for (const artifact of selected) {
      const res = await fetch(artifact.archive_download_url, { headers: ghHeaders(token), redirect: "follow" });
      if (!res.ok) continue;
      const zipPath = join(workDir, `${artifact.id}.zip`);
      const extractDir = join(workDir, `art-${artifact.id}`);
      writeFileSync(zipPath, new Uint8Array(await res.arrayBuffer()));
      const unzip = Bun.spawnSync(["unzip", "-qq", "-o", zipPath, "-d", extractDir], {
        stdout: "ignore",
        stderr: "ignore",
      });
      if (unzip.exitCode !== 0 || !existsSync(extractDir)) continue;

      for (const file of collectFiles(extractDir)) {
        const lower = file.toLowerCase();
        const text = readFileSync(file, "utf8");
        let parsed: CheckRecord[] = [];
        if (lower.endsWith("pairs.tsv") || lower.endsWith("lines.txt")) {
          parsed = parseCompareTable(text);
        } else if (lower.endsWith(".xml") && text.includes("<testsuite")) {
          parsed = parsePlaywrightJunit(text);
        } else if (lower.endsWith(".json") && text.includes('"suites"')) {
          try {
            parsed = parsePlaywrightJson(JSON.parse(text));
          } catch {
            parsed = [];
          }
        }
        for (const rec of parsed) merged.set(rec.id, rec);
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  return [...merged.values()];
}

async function fetchChangedFiles(repo: string, prevSha: string, currSha: string, token: string): Promise<string[] | null> {
  if (prevSha === currSha) return [];
  const res = await fetch(`https://api.github.com/repos/${repo}/compare/${prevSha}...${currSha}`, {
    headers: ghHeaders(token),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: { filename?: string; previous_filename?: string }[] };
  const files: string[] = [];
  for (const entry of data.files ?? []) {
    if (entry.filename) files.push(entry.filename);
    if (entry.previous_filename) files.push(entry.previous_filename);
  }
  return files;
}

async function updateRollingFlakyIssue(
  repo: string,
  token: string,
  result: FlakeComparisonResult,
  meta: RunComparisonMeta,
): Promise<void> {
  const headers = { ...ghHeaders(token), "Content-Type": "application/json" };

  // Ensure `flaky` label exists (422 = already exists).
  const labelRes = await fetch(`https://api.github.com/repos/${repo}/labels`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: FLAKY_LABEL,
      color: "FBCA04",
      description: "Checks whose verdict changed without spec, script, or src/ changes",
    }),
  });
  if (!labelRes.ok && labelRes.status !== 422) {
    throw new Error(`Failed ensuring label ${FLAKY_LABEL}: HTTP ${labelRes.status}`);
  }

  const openIssues = await ghJson<{ number: number; body?: string | null; html_url?: string }[]>(
    `https://api.github.com/repos/${repo}/issues?state=open&labels=${encodeURIComponent(FLAKY_LABEL)}&per_page=100`,
    token,
  );
  const existing = openIssues.find((issue) => typeof issue.body === "string" && issue.body.includes(ROLLING_MARKER));

  if (!existing && result.flakes.length === 0) {
    console.log("flake-tracker: no flakes and no open rolling flaky issue; nothing to open.");
    return;
  }

  const prevHistory = existing?.body ? parseFlakeIssueHistory(existing.body) : [];
  const nextHistory = mergeFlakeHistory(prevHistory, result.flakes, meta);
  const body = formatFlakeIssueBody(nextHistory, result, meta);
  const title = "Flaky checks tracker";

  if (existing) {
    const updated = await ghJson<{ html_url?: string }>(
      `https://api.github.com/repos/${repo}/issues/${existing.number}`,
      token,
      { method: "PATCH", headers, body: JSON.stringify({ title, body }) },
    );
    console.log(`flake-tracker: updated issue #${existing.number} (${updated.html_url ?? ""})`);
  } else {
    const created = await ghJson<{ number: number; html_url?: string }>(
      `https://api.github.com/repos/${repo}/issues`,
      token,
      { method: "POST", headers, body: JSON.stringify({ title, body, labels: [FLAKY_LABEL] }) },
    );
    console.log(`flake-tracker: opened issue #${created.number} (${created.html_url ?? ""})`);
  }
}

function writeSummary(markdown: string): void {
  console.log(markdown);
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) appendFileSync(summaryPath, `${markdown}\n`);
}

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required");

  const dryRun = process.argv.includes("--dry-run");
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const event = eventPath && existsSync(eventPath) ? (JSON.parse(readFileSync(eventPath, "utf8")) as Record<string, unknown>) : {};
  const wfRunPayload = event.workflow_run as WorkflowRunSummary | undefined;
  const inputs = (event.inputs ?? {}) as { workflow?: string; run_id?: string };

  let currentRun: WorkflowRunSummary | undefined;
  let workflowFile: string;

  if (wfRunPayload?.id) {
    currentRun = await ghJson<WorkflowRunSummary>(
      `https://api.github.com/repos/${repo}/actions/runs/${wfRunPayload.id}`,
      token,
    );
    workflowFile = currentRun.path || wfRunPayload.path || ".github/workflows/ci.yml";
  } else if (inputs.run_id && /^\d+$/.test(inputs.run_id.trim())) {
    currentRun = await ghJson<WorkflowRunSummary>(
      `https://api.github.com/repos/${repo}/actions/runs/${inputs.run_id.trim()}`,
      token,
    );
    workflowFile = currentRun.path || ".github/workflows/ci.yml";
  } else {
    workflowFile = inputs.workflow === "pw-compare" ? ".github/workflows/pw-compare.yml" : ".github/workflows/ci.yml";
    const fileName = basename(workflowFile);
    const list = await ghJson<{ workflow_runs: WorkflowRunSummary[] }>(
      `https://api.github.com/repos/${repo}/actions/workflows/${fileName}/runs?status=completed&per_page=20`,
      token,
    );
    currentRun = list.workflow_runs.find((run) => {
      if (run.conclusion === "cancelled" || run.conclusion === "skipped") return false;
      if (fileName === "ci.yml" && run.event !== "schedule") return false;
      return true;
    });
  }

  if (!currentRun) {
    writeSummary("## Flake tracker\n\nNo completed workflow run found to inspect.");
    return;
  }

  const isCiNightly = workflowFile.endsWith("/ci.yml");
  const workflowLabel = isCiNightly ? "CI (nightly)" : "Script against spec (pw-compare)";
  const workflowIdOrFile = currentRun.workflow_id ?? basename(workflowFile);
  const historyList = await ghJson<{ workflow_runs: WorkflowRunSummary[] }>(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflowIdOrFile}/runs?status=completed&per_page=30`,
    token,
  );
  const previousRun = selectPreviousRun(historyList.workflow_runs, currentRun, { matchEvent: isCiNightly });

  if (!previousRun) {
    writeSummary(`## Flake tracker — ${workflowLabel}\n\nNo previous completed run found before [#${currentRun.id}](${currentRun.html_url}).`);
    return;
  }

  const [previousChecks, currentChecks, changedFiles] = await Promise.all([
    readRunVerdicts(repo, previousRun.id, token),
    readRunVerdicts(repo, currentRun.id, token),
    fetchChangedFiles(repo, previousRun.head_sha, currentRun.head_sha, token),
  ]);

  if (previousChecks.length === 0 || currentChecks.length === 0) {
    writeSummary(
      `## Flake tracker — ${workflowLabel}\n\nSkipped comparison between [#${previousRun.id}](${previousRun.html_url}) (${previousChecks.length} checks) and [#${currentRun.id}](${currentRun.html_url}) (${currentChecks.length} checks): verdict report artifacts were not present on both runs.`,
    );
    return;
  }

  if (changedFiles === null) {
    writeSummary(
      `## Flake tracker — ${workflowLabel}\n\nSkipped comparison: could not compute git diff between \`${shortSha(previousRun.head_sha)}\` and \`${shortSha(currentRun.head_sha)}\`.`,
    );
    return;
  }

  const meta: RunComparisonMeta = {
    workflowLabel,
    repository: repo,
    currentRunId: currentRun.id,
    currentRunUrl: currentRun.html_url,
    currentHeadSha: currentRun.head_sha,
    previousRunId: previousRun.id,
    previousRunUrl: previousRun.html_url,
    previousHeadSha: previousRun.head_sha,
    comparedAt: new Date().toISOString(),
  };

  const result = diffVerdicts(previousChecks, currentChecks, changedFiles);
  writeSummary(formatJobSummary(result, meta));

  if (!dryRun) {
    await updateRollingFlakyIssue(repo, token, result, meta);
  }
}

if (import.meta.main) {
  await main();
}
