// scripts/review-current.ts
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";

export const POLICY = "v1";
const OBJECT_ID = /^[0-9a-f]{40}$/;
const PATCH_ID = /^(?:[0-9a-f]{40}|empty)$/;
const ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const REVIEW_PERMISSIONS = new Set(["admin", "maintain", "write"]);

// Trusted policy, deliberately closed. A new component or a pin stays signed
// until the base tree explicitly lists it. The matrix index is included in
// this reporting policy's exclusion alongside the existing component records.
const MATRIX_RECORDS = [
  "app-bar", "badge", "bottom-app-bar", "bottom-sheet", "button-group", "button",
  "card", "carousel", "checkbox", "chips", "datepicker", "dialog", "divider",
  "extended-fab", "fab-menu", "fab", "icon-button", "index", "list",
  "loading-indicator", "menu", "navigation-bar", "navigation-drawer",
  "navigation-rail", "progress", "radios", "search", "segmented-button", "select",
  "side-sheet", "slider", "snackbar", "split-button", "switch", "tabs",
  "text-field", "timepicker", "toolbar", "tooltip",
].map(name => `:(top,exclude,literal)conformance/matrix/${name}.json`);

interface GitOptions {
  input?: Uint8Array;
  // Only for the fetch against the checkout's repository, never a fork URL.
  authorization?: string;
}

function runGit(repo: string, args: string[], { input, authorization }: GitOptions = {}) {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    LANG: "C",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_NO_REPLACE_OBJECTS: "1",
  };
  if (authorization) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.extraHeader";
    env.GIT_CONFIG_VALUE_0 = authorization;
  }
  return spawnSync("git", ["-c", "core.attributesFile=/dev/null", ...args], {
    cwd: repo, env, input, maxBuffer: 64 * 1024 * 1024,
  });
}

function gitOutput(repo: string, args: string[], options?: GitOptions): Uint8Array {
  const result = runGit(repo, args, options);
  if (result.status === null) throw new Error(`Git ${args[0]} could not complete.`);
  if (result.status !== 0) throw new Error(`Git ${args[0]} failed (exit ${result.status}).`);
  return result.stdout;
}

export const git = (repo: string, args: string[], options?: GitOptions): string =>
  Buffer.from(gitOutput(repo, args, options)).toString().trim();

export const isObjectId = (value: string): boolean => OBJECT_ID.test(value);

function requireObjectIds(...ids: string[]): void {
  if (!ids.every(isObjectId)) throw new Error("Missing or invalid immutable Git revision.");
}

export function mergeBase(repo: string, target: string, head: string): string {
  requireObjectIds(target, head);
  if (git(repo, ["rev-parse", "--is-shallow-repository"]) !== "false") {
    throw new Error("The PR history is shallow.");
  }
  const base = git(repo, ["merge-base", "--all", target, head]);
  if (!isObjectId(base)) throw new Error("The PR does not have a unique merge base.");
  return base;
}

export function patchId(repo: string, base: string, head: string): string {
  requireObjectIds(base, head);
  // Preserve the diff bytes through the pipe, including non-UTF-8 source.
  const input = gitOutput(repo, [
    "diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff",
    "--no-textconv", "--no-indent-heuristic", "--diff-algorithm=myers",
    "--src-prefix=a/", "--dst-prefix=b/", "--no-relative", "--no-color",
    "--ignore-submodules=none", "--submodule=short", "-O/dev/null", "-U0",
    base, head, "--", ".", ...MATRIX_RECORDS,
  ]);
  if (!input.length) return "empty";
  const result = git(repo, ["patch-id", "--verbatim"], { input });
  const match = /^([0-9a-f]{40}) [0-9a-f]{40}$/.exec(result);
  if (!match) throw new Error("The signed diff did not produce one patch ID.");
  return match[1]!;
}

const FAMILIES = {
  gpt: "OpenAI", codex: "OpenAI", gemini: "Google", claude: "Anthropic",
  grok: "xAI", deepseek: "DeepSeek",
} as const;
type Lab = typeof FAMILIES[keyof typeof FAMILIES];

function labOf(agent: string): Lab | undefined {
  // AGENTS.md documents both "Model · role" and "Model · effort · role"; the
  // model before the first middle dot names the lab either way.
  const match = /^([A-Za-z0-9][A-Za-z0-9._ -]*) · (?:[A-Za-z][A-Za-z -]* · )?[A-Za-z][A-Za-z -]*$/.exec(agent);
  if (!match) return;
  const families = match[1]!.toLowerCase().split(/[ -]+/);
  const family = families[0] as keyof typeof FAMILIES;
  if (!Object.hasOwn(FAMILIES, family)) return;
  const lab = FAMILIES[family];
  if (families.some(word => Object.hasOwn(FAMILIES, word) && FAMILIES[word as keyof typeof FAMILIES] !== lab)) return;
  return lab;
}

// A quoted template or fenced example is not a standalone declaration.
function standaloneLines(body: string): string[] {
  const lines: string[] = [];
  let fence: string | undefined;
  for (const line of body.trimEnd().split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) {
      if (marker) fence = marker[1]!;
      else lines.push(line);
    } else if (marker && marker[1]!.startsWith(fence) && !marker[2]!.trim()) {
      fence = undefined;
    }
  }
  return lines;
}

const AGENT = /^(?:Agent:|\*\*Agent:\*\*)(?:[ \t]|$)/i;

function bodyLab(lines: string[], finalRequired: boolean): Lab | undefined {
  const declarations = lines.filter(line => AGENT.test(line));
  if (declarations.length !== 1 || (finalRequired && declarations[0] !== lines.at(-1))) return;
  return labOf(declarations[0]!.replace(AGENT, "").trim());
}

const parentsOf = (repo: string, commit: string): string[] =>
  git(repo, ["show", "-s", "--format=%P", commit]).split(/\s+/).filter(Boolean);

export function isAncestor(repo: string, ancestor: string, head: string): boolean {
  requireObjectIds(ancestor, head);
  const result = runGit(repo, ["merge-base", "--is-ancestor", ancestor, head]);
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  throw new Error("Git could not determine the ancestor relationship.");
}

export function cleanMerge(repo: string, commit: string, first: string, second: string): boolean {
  requireObjectIds(commit, first, second);
  if (parentsOf(repo, commit).join(" ") !== `${first} ${second}`) return false;
  const result = runGit(repo, ["merge-tree", "--write-tree", first, second]);
  return result.status === 0 && result.stdout.toString().trim() === git(repo, ["show", "-s", "--format=%T", commit]);
}

function cleanCatchUp(repo: string, commit: string, target: string): boolean {
  const [first, second, extra] = parentsOf(repo, commit);
  if (!first || !second || extra) return false;
  if (!isAncestor(repo, second, target) || isAncestor(repo, first, target)) return false;
  return cleanMerge(repo, commit, first, second)
    && patchId(repo, mergeBase(repo, second, first), first) === patchId(repo, second, commit);
}

export function authorLabs(repo: string, body: string, base: string, head: string): Set<Lab> {
  requireObjectIds(base, head);
  const prLab = bodyLab(standaloneLines(body), true);
  if (!prLab) throw new Error("The PR body needs one unambiguous final Agent line.");
  const labs = new Set<Lab>([prLab]);
  const commits = git(repo, ["rev-list", `${base}..${head}`]).split(/\s+/).filter(Boolean);
  for (const commit of commits) {
    const trailers = git(repo, ["show", "-s", "--format=%(trailers:key=Agent,only)", commit]);
    if (!trailers && cleanCatchUp(repo, commit, base)) continue;
    const lab = bodyLab(trailers.split(/\r?\n/), true);
    if (!lab) throw new Error(`Commit ${commit} needs one unambiguous Agent trailer.`);
    labs.add(lab);
  }
  return labs;
}

export interface ReviewRecord {
  source: "comment" | "review";
  id: number;
  body: string;
  association?: string;
  login?: string;
  userType?: string;
  permission?: string;
  state?: string;
  commit?: string;
}

interface Signature {
  patch: string;
  lab: Lab;
  head?: string;
  base?: string;
}

export function reviewCandidate(record: ReviewRecord): boolean {
  return (record.source === "comment" || record.state === "COMMENTED")
    && Number.isSafeInteger(record.id) && record.id > 0
    && typeof record.login === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(record.login)
    && record.userType === "User" && ASSOCIATIONS.has(record.association ?? "");
}

function eligible(record: ReviewRecord): boolean {
  return reviewCandidate(record) && REVIEW_PERMISSIONS.has(record.permission ?? "");
}

export function parseSignature(record: ReviewRecord): Signature | null {
  if (!eligible(record)) return null;
  const lines = standaloneLines(record.body);
  const signatures = lines.filter(line => /^Review-Patch:/i.test(line));
  if (signatures.length !== 1) return null;
  const match = /^Review-Patch: v1 (\S+)(?: ([0-9a-f]{40}) ([0-9a-f]{40}))?$/.exec(signatures[0]!);
  const lab = bodyLab(lines, false);
  if (!match || !PATCH_ID.test(match[1]!) || !lab) return null;
  const [, patch, head, base] = match;
  if (record.source === "review" && (!record.commit || !isObjectId(record.commit) || (head && head !== record.commit))) return null;
  return { patch: patch!, lab, head: head ?? record.commit, base };
}

export interface ReviewReport {
  verdict: "pass" | "fail" | "unverifiable";
  text: string;
}

export function unverifiable(reason: string): ReviewReport {
  return { verdict: "unverifiable", text: `## Review current: unverifiable\n\nPolicy \`${POLICY}\`. ${reason}\n` };
}

export function reportReview(repo: string, input: {
  target: string;
  head: string;
  body: string;
  records: ReviewRecord[];
  fetchRevision?: (sha: string) => void;
}): ReviewReport {
  const { target, head, body, records, fetchRevision } = input;
  try {
    const base = mergeBase(repo, target, head);
    const patch = patchId(repo, base, head);
    const details = `Policy \`${POLICY}\` · PR head \`${head}\` · merge base \`${base}\` · patch \`${patch}\`.`;
    const report = (verdict: ReviewReport["verdict"], message: string): ReviewReport => ({
      verdict, text: `## Review current: ${verdict}\n\n${details}\n\n${message}\n`,
    });
    let labs: Set<Lab>;
    try { labs = authorLabs(repo, body, base, head); }
    catch (error) { return report("unverifiable", (error as Error).message); }
    const sign = `Post a new COMMENTED review or PR comment with \`Review-Patch: ${POLICY} ${patch} ${head} ${base}\` and your Agent line. Then requeue if needed.`;
    let stale: string | undefined;
    let invalid = false;
    for (const record of records) {
      if (!eligible(record) || !/^Review-Patch:/im.test(record.body)) continue;
      const signature = parseSignature(record);
      if (!signature || labs.has(signature.lab)) {
        invalid = true;
        continue;
      }
      try {
        if (signature.head) {
          fetchRevision?.(signature.head);
          // GitHub supplies the reviewed head on a COMMENTED review, even
          // when its short receipt omits the historical revisions.
          const signedBase = signature.base ?? mergeBase(repo, target, signature.head);
          if (!isAncestor(repo, signedBase, target) || !isAncestor(repo, signedBase, signature.head)
            || patchId(repo, signedBase, signature.head) !== signature.patch) {
            invalid = true;
            continue;
          }
        }
      } catch {
        invalid = true;
        continue;
      }
      if (signature.patch === patch) {
        return report("pass", `An eligible cross-lab ${record.source} (#${record.id}) signed the current patch.`);
      }
      stale = signature.patch;
    }
    if (stale) return report("fail", `The current PR patch is \`${patch}\`. The eligible reviewer signed \`${stale}\` under policy \`${POLICY}\`. Review the changes since the signed revision and post a new COMMENTED review or PR comment with \`Review-Patch: ${POLICY} ${patch} ${head} ${base}\` and your Agent line. Then requeue if needed.`);
    if (invalid) {
      return report("unverifiable", `No eligible cross-lab signature could be verified. Check the Agent line, author labs and signed revisions. ${sign}`);
    }
    return report("fail", `No eligible review signature was found for the current PR patch. ${sign}`);
  } catch (error) {
    return unverifiable((error as Error).message);
  }
}
