// Overlap resolution before the main forward-merge resolver runs.
//
// next can carry check entries, contributor prose and package scripts that a
// patch release does not ship. Resolve only those exact overlaps when next
// already holds every release change; every other conflict stays for
// forward-merge.ts or stops the merge.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readmeSizeTable } from "../readme-sizes";
import { stylesheetBaseline } from "../stylesheet-pins";

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function git(cwd: string, args: readonly string[], trim = true): Promise<GitResult> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: trim ? stdout.trim() : stdout, stderr: stderr.trim() };
}

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** True when every place main changed base is already the same in next. */
export function changesIncludedInNext(base: unknown, next: unknown, main: unknown): boolean {
  if (canonicalJson(base) === canonicalJson(main)) return true;
  if (isJsonObject(base) && isJsonObject(next) && isJsonObject(main)) {
    const keys = new Set([...Object.keys(base), ...Object.keys(next), ...Object.keys(main)]);
    for (const key of keys) {
      const inBase = Object.prototype.hasOwnProperty.call(base, key);
      const inNext = Object.prototype.hasOwnProperty.call(next, key);
      const inMain = Object.prototype.hasOwnProperty.call(main, key);
      if (!inMain) {
        if (inBase && inNext) return false;
        continue;
      }
      if (!changesIncludedInNext(inBase ? base[key] : undefined, inNext ? next[key] : undefined, main[key])) {
        return false;
      }
    }
    return true;
  }
  return canonicalJson(next) === canonicalJson(main);
}

interface CiCheckGroup {
  browsers: string;
  checks: Set<string>;
  checkOrder: readonly string[];
  args?: string;
}

const ALLOWED_GROUP_KEYS = new Set(["group", "browsers", "checks", "args"]);

function parseGroupsArray(value: unknown): Map<string, CiCheckGroup> | null {
  if (!Array.isArray(value)) return null;
  const groups = new Map<string, CiCheckGroup>();
  for (const item of value) {
    if (!isJsonObject(item)) return null;
    for (const key of Object.keys(item)) {
      if (!ALLOWED_GROUP_KEYS.has(key)) return null;
    }
    const { group, browsers, checks, args } = item;
    if (typeof group !== "string" || typeof browsers !== "string" || !Array.isArray(checks) ||
      checks.some(check => typeof check !== "string") || (args !== undefined && typeof args !== "string") ||
      groups.has(group)) {
      return null;
    }
    const checkOrder = checks as string[];
    const checkSet = new Set(checkOrder);
    if (checkSet.size !== checkOrder.length) return null;
    groups.set(group, args === undefined
      ? { browsers, checks: checkSet, checkOrder }
      : { browsers, checks: checkSet, checkOrder, args });
  }
  return groups;
}

export function parseCiCheckGroupsJson(text: string): Map<string, CiCheckGroup> | null {
  try {
    return parseGroupsArray(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/** Find the balanced `[`..`]` array body of `export const GROUPS = [...]` and parse it as JSON-compatible literals. */
function ciCheckGroups(text: string): { rest: string; groups: Map<string, CiCheckGroup> } | null {
  const declRe = /export\s+const\s+GROUPS(?:\s*:\s*readonly\s+Group\[\])?\s*=\s*\[/g;
  const first = declRe.exec(text);
  if (!first || declRe.exec(text)) return null;
  const openBracket = first.index + first[0].length - 1;

  let depth = 0;
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;
  let closeBracket = -1;
  let body = "";

  for (let i = openBracket; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        body += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      body += ch;
      if (ch === "\\") {
        if (next === undefined) return null;
        body += next;
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      body += ch;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        body += ch;
        closeBracket = i;
        break;
      }
    }
    body += ch;
  }
  if (closeBracket < 0) return null;

  // Convert unquoted object keys (`group:`, `browsers:`, `checks:`, `args:`) outside
  // strings to JSON keys and strip trailing commas before `}` or `]`.
  let json = "";
  let str = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (str) {
      json += ch;
      if (ch === "\\") {
        json += body[i + 1] ?? "";
        i++;
      } else if (ch === '"') {
        str = false;
      }
      continue;
    }
    if (ch === '"') {
      str = true;
      json += ch;
      continue;
    }
    const keyMatch = /^(group|browsers|checks|args)(?=\s*:)/.exec(body.slice(i));
    if (keyMatch && (i === 0 || !/[A-Za-z0-9_$]/.test(body[i - 1]!))) {
      json += `"${keyMatch[1]}"`;
      i += keyMatch[1]!.length - 1;
      continue;
    }
    json += ch;
  }
  json = json.replace(/,(\s*[}\]])/g, "$1");

  const groups = parseCiCheckGroupsJson(json);
  if (!groups) return null;
  const rest = `${text.slice(0, first.index)}/*GROUPS*/${text.slice(closeBracket + 1)}`;
  return { rest, groups };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * When `main` reordered the items it shares with `base`, `next` must preserve
 * `main`'s relative order for those shared items.
 */
function preservesMainOrder(
  baseOrder: readonly string[],
  nextOrder: readonly string[],
  mainOrder: readonly string[],
): boolean {
  const baseSet = new Set(baseOrder);
  const mainSet = new Set(mainOrder);
  const baseShared = baseOrder.filter(item => mainSet.has(item));
  const mainShared = mainOrder.filter(item => baseSet.has(item));
  if (arraysEqual(baseShared, mainShared)) return true;
  const sharedSet = new Set(mainShared);
  const nextShared = nextOrder.filter(item => sharedSet.has(item));
  return arraysEqual(nextShared, mainShared);
}

function nextCoversMainGroups(
  base: Map<string, CiCheckGroup>,
  next: Map<string, CiCheckGroup>,
  main: Map<string, CiCheckGroup>,
): boolean {
  if (!preservesMainOrder([...base.keys()], [...next.keys()], [...main.keys()])) return false;
  for (const [group, mainGroup] of main) {
    const nextGroup = next.get(group);
    if (!nextGroup || nextGroup.browsers !== mainGroup.browsers || nextGroup.args !== mainGroup.args) return false;
    for (const check of mainGroup.checks) if (!nextGroup.checks.has(check)) return false;
  }
  for (const [group, baseGroup] of base) {
    const mainGroup = main.get(group);
    const nextGroup = next.get(group);
    if (!mainGroup) {
      if (nextGroup) return false;
      continue;
    }
    if (!nextGroup) continue;
    for (const check of baseGroup.checks) {
      if (!mainGroup.checks.has(check) && nextGroup.checks.has(check)) return false;
    }
    if (!preservesMainOrder(baseGroup.checkOrder, nextGroup.checkOrder, mainGroup.checkOrder)) return false;
  }
  return true;
}

/** True when `next`'s `scripts/ci-check-groups.json` contains every `main` change and drops nothing `main` dropped. */
export function nextCoversMainCheckGroupsJson(base: string, next: string, main: string): boolean {
  const baseGroups = parseCiCheckGroupsJson(base);
  const nextGroups = parseCiCheckGroupsJson(next);
  const mainGroups = parseCiCheckGroupsJson(main);
  if (!baseGroups || !nextGroups || !mainGroups) return false;
  return nextCoversMainGroups(baseGroups, nextGroups, mainGroups);
}

/**
 * True when `next`'s check matrix contains every `main` change, drops nothing
 * `main` dropped, and `main` made no unmerged change outside `GROUPS`
 * (three-way rule: `main`'s rest equals `base`'s rest or `next`'s rest).
 * When `next` moved `GROUPS` into `scripts/ci-check-groups.json`, pass that
 * JSON in `nextGroupsJson` so the transition merge can compare against it.
 */
export function nextCoversMainCiChecks(base: string, next: string, main: string, nextGroupsJson?: string): boolean {
  const baseMatrix = ciCheckGroups(base);
  const mainMatrix = ciCheckGroups(main);
  if (!baseMatrix || !mainMatrix) return false;
  if (nextGroupsJson !== undefined) {
    if (mainMatrix.rest !== baseMatrix.rest) return false;
    const nextGroups = parseCiCheckGroupsJson(nextGroupsJson);
    if (!nextGroups) return false;
    return nextCoversMainGroups(baseMatrix.groups, nextGroups, mainMatrix.groups);
  }
  const nextMatrix = ciCheckGroups(next);
  if (!nextMatrix) return false;
  if (mainMatrix.rest !== baseMatrix.rest && mainMatrix.rest !== nextMatrix.rest) return false;
  return nextCoversMainGroups(baseMatrix.groups, nextMatrix.groups, mainMatrix.groups);
}

function sizeBlock(text: string): string | undefined {
  const table = readmeSizeTable(text);
  if (table === undefined || text.match(/<!-- \/?sizes -->/g)?.length !== 2) return undefined;
  return `<!-- sizes -->${table}<!-- /sizes -->`;
}

const MATRIX_RECORD_FILE = /^conformance\/matrix\/[^/]+\.json$/;

function staysForForwardMerge(file: string): boolean {
  return file === "SIZES.md" ||
    file === "conformance/matrix/index.json" ||
    file === stylesheetBaseline ||
    (MATRIX_RECORD_FILE.test(file) && file !== "conformance/matrix/index.json");
}

async function readStages(cwd: string, file: string): Promise<[string, string, string] | null> {
  const [base, next, main] = await Promise.all([
    git(cwd, ["show", `:1:${file}`], false),
    git(cwd, ["show", `:2:${file}`], false),
    git(cwd, ["show", `:3:${file}`], false),
  ]);
  if (base.code !== 0 || next.code !== 0 || main.code !== 0) return null;
  return [base.stdout, next.stdout, main.stdout];
}

/** The merged README text, or null when a prose conflict must stop the merge. */
async function planReadme(cwd: string): Promise<string | null> {
  const stages = await readStages(cwd, "README.md");
  if (!stages) return null;
  const [base, next, main] = stages;
  const release = sizeBlock(main);
  const current = sizeBlock(next);
  const baseBlock = sizeBlock(base);
  if (!release || !current || !baseBlock) return null;
  const contents = next.replace(current, () => release);
  const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-overlap-"));
  try {
    const paths = ["next", "base", "main"].map(name => join(scratch, name));
    const baseText = base.replace(baseBlock, () => release);
    await Promise.all([contents, baseText, main].map((text, index) => writeFile(paths[index]!, text)));
    const merged = await git(cwd, ["merge-file", "-p", ...paths], false);
    if (merged.code !== 0 || sizeBlock(merged.stdout) !== release) return null;
    return merged.stdout;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function planPackage(cwd: string): Promise<string | null> {
  const stages = await readStages(cwd, "package.json");
  if (!stages) return null;
  const [baseRaw, nextRaw, mainRaw] = stages;
  try {
    const base = JSON.parse(baseRaw) as unknown;
    const next = JSON.parse(nextRaw) as unknown;
    const main = JSON.parse(mainRaw) as unknown;
    if (!isJsonObject(base) || !isJsonObject(next) || !isJsonObject(main)) return null;
    delete base.version;
    delete next.version;
    delete main.version;
    if (!changesIncludedInNext(base, next, main)) return null;
  } catch {
    return null;
  }
  return `${nextRaw.trimEnd()}\n`;
}

async function planCiChecks(cwd: string): Promise<boolean> {
  const stages = await readStages(cwd, "scripts/ci-checks.ts");
  if (!stages) return false;
  const [base, next, main] = stages;
  if (ciCheckGroups(next.trimEnd())) {
    return nextCoversMainCiChecks(base.trimEnd(), next.trimEnd(), main.trimEnd());
  }
  const nextJson = await git(cwd, ["show", "HEAD:scripts/ci-check-groups.json"], false);
  if (nextJson.code !== 0) return false;
  return nextCoversMainCiChecks(base.trimEnd(), next.trimEnd(), main.trimEnd(), nextJson.stdout);
}

async function planCheckGroupsJson(cwd: string): Promise<boolean> {
  const stages = await readStages(cwd, "scripts/ci-check-groups.json");
  if (!stages) return false;
  const [base, next, main] = stages;
  return nextCoversMainCheckGroupsJson(base, next, main);
}

export async function mergeWithOverlapResolutions(cwd: string, mainRef: string): Promise<GitResult> {
  const merge = await git(cwd, ["merge", "--no-ff", "--no-commit", mainRef]);
  if (merge.code === 0) return merge;
  const unmerged = await git(cwd, ["diff", "--name-only", "--diff-filter=U"]);
  if (unmerged.code !== 0) return merge;
  const files = unmerged.stdout.split("\n").map(line => line.trim()).filter(Boolean);
  const overlaps = new Set(["README.md", "package.json", "scripts/ci-checks.ts", "scripts/ci-check-groups.json"]);
  if (files.some(file => !overlaps.has(file) && !staysForForwardMerge(file))) return merge;

  const readme = files.includes("README.md") ? await planReadme(cwd) : undefined;
  if (readme === null) return merge;
  const packageText = files.includes("package.json") ? await planPackage(cwd) : undefined;
  if (packageText === null) return merge;
  const ciChecks = files.includes("scripts/ci-checks.ts") ? await planCiChecks(cwd) : true;
  if (!ciChecks) return merge;
  const checkGroupsJson = files.includes("scripts/ci-check-groups.json") ? await planCheckGroupsJson(cwd) : true;
  if (!checkGroupsJson) return merge;

  if (readme !== undefined) {
    await writeFile(join(cwd, "README.md"), readme);
    if ((await git(cwd, ["add", "--", "README.md"])).code !== 0) return merge;
  }
  if (packageText !== undefined) {
    await writeFile(join(cwd, "package.json"), packageText);
    if ((await git(cwd, ["add", "--", "package.json"])).code !== 0) return merge;
  }
  if (files.includes("scripts/ci-checks.ts")) {
    if ((await git(cwd, ["checkout", "--ours", "--", "scripts/ci-checks.ts"])).code !== 0) return merge;
    if ((await git(cwd, ["add", "--", "scripts/ci-checks.ts"])).code !== 0) return merge;
  }
  if (files.includes("scripts/ci-check-groups.json")) {
    if ((await git(cwd, ["checkout", "--ours", "--", "scripts/ci-check-groups.json"])).code !== 0) return merge;
    if ((await git(cwd, ["add", "--", "scripts/ci-check-groups.json"])).code !== 0) return merge;
  }

  const remaining = await git(cwd, ["diff", "--name-only", "--diff-filter=U"]);
  if (remaining.code === 0 && remaining.stdout.trim() === "") return { ...merge, code: 0 };
  return merge;
}
