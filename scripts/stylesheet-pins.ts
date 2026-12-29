// scripts/stylesheet-pins.ts
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isOutsidePullRequest, type OutsidePullRequest } from "./main-ci-proof";

export const stylesheetBaseline = "scripts/fixtures/sass-config-baseline.json";
export const combinedStylesheetPayloads = ["elements/styles.js", "styles.css"] as const;

export const stylesheetPayloadDigest = (text: string): string =>
  createHash("sha256").update(text.replace(/^\/\*! material v[^\n]*\*\/\n?/, "")).digest("hex");

/** Compare the packed inventory and the hashes checked on every pull request. */
export const defaultPayloadDrift = (
  payloads: Record<string, string>,
  pinned: Record<string, string>,
): string[] => {
  const drifted: string[] = [];
  for (const path of [...new Set([...Object.keys(pinned), ...Object.keys(payloads)])].sort()) {
    const actual = payloads[path];
    const expected = pinned[path];
    if (actual === expected) continue;
    if (actual !== undefined && expected !== undefined &&
      combinedStylesheetPayloads.some(combined => combined === path)) continue;
    drifted.push(actual === undefined ? `- ${path}` : expected === undefined ? `+ ${path}: ${actual}` : `~ ${path}: ${actual}`);
  }
  return drifted;
};

export interface OutsidePinNoticeContext {
  outside: boolean;
  number?: number;
  baseSha?: string;
}

const SHA40_RE = /^[0-9a-f]{40}$/i;

/** True only for a proven outside pull request targeting `next`. Fails closed. */
export async function outsidePinNoticeContext(env: NodeJS.ProcessEnv): Promise<OutsidePinNoticeContext> {
  if (env.GITHUB_EVENT_NAME !== "pull_request") return { outside: false };
  const path = env.GITHUB_EVENT_PATH;
  if (!path) return { outside: false };
  let event: unknown;
  try {
    event = await Bun.file(path).json();
  } catch {
    return { outside: false };
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) return { outside: false };
  const pull = (event as { pull_request?: unknown }).pull_request;
  if (!pull || typeof pull !== "object" || Array.isArray(pull)) return { outside: false };
  const repository = env.GITHUB_REPOSITORY?.trim() || "floor/material";
  if (!isOutsidePullRequest(pull as OutsidePullRequest, repository)) return { outside: false };
  const base = (pull as { base?: { ref?: unknown; sha?: unknown } }).base;
  if (base?.ref !== "next") return { outside: false };
  if (typeof base.sha !== "string" || !SHA40_RE.test(base.sha)) return { outside: false };
  const rawNumber = (event as { number?: unknown }).number ?? (pull as { number?: unknown }).number;
  const number = typeof rawNumber === "number" && Number.isSafeInteger(rawNumber) && rawNumber > 0 ? rawNumber : undefined;
  return { outside: true, ...(number !== undefined ? { number } : {}), baseSha: base.sha };
}

/** Read only modified (`M`) file paths between `baseSha` and `HEAD`. Added/deleted/renamed files never explain `~` pin drift. Returns `null` on any failure. */
export function readPullChangedFiles(baseSha: string, cwd = process.cwd()): string[] | null {
  if (!SHA40_RE.test(baseSha)) return null;
  const res = spawnSync("git", ["diff", "--name-status", baseSha, "HEAD"], { cwd, encoding: "utf8" });
  if (res.status !== 0 || typeof res.stdout !== "string") return null;
  const modified: string[] = [];
  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const [status, ...rest] = line.split("\t");
    if (status === "M" && rest.length === 1 && rest[0]) {
      modified.push(rest[0]);
    }
  }
  return modified;
}

const SINGLE_COMPONENT_SCSS_PATTERNS = [
  /^src\/styles\/components\/_([a-z0-9-]+)\.scss$/,
  /^src\/styles\/elements\/([a-z0-9-]+)\.scss$/,
  /^src\/styles\/elements\/hosts\/([a-z0-9-]+)\.scss$/,
  /^src\/styles\/elements\/preupgrade\/([a-z0-9-]+)\.scss$/,
];

const isStylesheetPayload = (path: string): boolean =>
  path.endsWith(".css") ||
  /^styles\/[^/]+\.js$/.test(path) ||
  /^elements\/css\/[^/]+\.js$/.test(path) ||
  path === "elements/styles.js";

const isExplainedByChangedFiles = (path: string, changedSet: ReadonlySet<string>, changedFiles: readonly string[]): boolean => {
  if (path.endsWith(".js")) {
    const stem = path.slice(0, -3);
    if (changedSet.has(`src/${stem}.ts`) || changedSet.has(`src/${stem}.tsx`)) return true;
  }
  if ((path === "ssr/index.js" || path === "ssr/browser.js") && changedFiles.some(f => f.startsWith("src/ssr/"))) {
    return true;
  }
  if (isStylesheetPayload(path)) {
    const scssFiles = changedFiles.filter(f => f.startsWith("src/styles/") && f.endsWith(".scss"));
    if (scssFiles.length === 0) return false;
    const componentNames = new Set<string>();
    for (const file of scssFiles) {
      for (const re of SINGLE_COMPONENT_SCSS_PATTERNS) {
        const m = file.match(re);
        if (m) {
          componentNames.add(m[1]!);
          break;
        }
      }
    }
    if (componentNames.size === 0) return false;
    if (path === "styles.css" || path === "elements/styles.js" || path === "elements/css/index.js") return true;
    for (const name of componentNames) {
      if (
        path === `styles/${name}.css` ||
        path === `styles/${name}.js` ||
        path === `elements/css/${name}.css` ||
        path === `elements/css/${name}.js` ||
        path === `elements/css/hosts/${name}.css` ||
        path === `elements/preupgrade/${name}.css`
      ) {
        return true;
      }
    }
  }
  return false;
};

/**
 * Check whether every drift line in `defaultPayloadDrift` is a `~` hash change
 * explained by the pull request's changed `src/` files. Fails closed.
 */
export function evaluateOutsidePayloadDrift(
  drifted: readonly string[],
  changedFiles: readonly string[] | null,
): { waived: boolean; unexplained: string[] } {
  if (!changedFiles || changedFiles.length === 0) {
    return { waived: false, unexplained: [...drifted] };
  }
  const changedSet = new Set(changedFiles);
  const unexplained: string[] = [];
  for (const line of drifted) {
    const match = /^~ ([^:]+): [0-9a-f]+$/i.exec(line);
    if (!match) {
      unexplained.push(line);
      continue;
    }
    const path = match[1]!;
    if (!isExplainedByChangedFiles(path, changedSet, changedFiles)) {
      unexplained.push(line);
    }
  }
  return { waived: unexplained.length === 0, unexplained };
}

/** True only when a proven outside PR into `next` modifies a single-component stylesheet under `src/styles/`. */
export function canWaiveCombinedStylesheetPins(
  ctx: OutsidePinNoticeContext,
  changedFiles: readonly string[] | null,
): boolean {
  if (!ctx.outside || !changedFiles || changedFiles.length === 0) return false;
  return changedFiles.some(f => SINGLE_COMPONENT_SCSS_PATTERNS.some(re => re.test(f)));
}
