#!/usr/bin/env bun
/**
 * Changelog fragments: one file per pull request under `.changes/`.
 *
 * New fragments use one short, referenced component entry.
 *
 *   Section: Fixed
 *
 *   **Button**: The pressed layer stays inside the button. (#123)
 *
 * The assembler groups the fragments into a release section and deletes the
 * files it consumed. A release pull request runs:
 *
 *   bun run changelog:assemble 3.14.2 2026-11-16
 *
 * The section body sorts by section order (Added, Changed, Deprecated, Fixed),
 * then by fragment filename in byte order, so two pull requests that each add
 * a fragment merge in either order with no conflict and the same output.
 *
 * The check runs on every pull request: a change under `src/` adds a fragment,
 * and CHANGELOG.md is edited on release branches or when importing the
 * exact stable release notes from main into next. CI supplies the PR refs.
 */
import { readdirSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkForwardMergeVersionFloor } from "./release/forward-merge";
import { githubCreditApi, handlesFromCommitAuthors, outsideCreditErrors } from "./outside-credit";
import { changelogSection } from "./release-notes";

export const FRAGMENT_DIR = ".changes";
export const SECTION_ORDER = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as const;
export type Section = (typeof SECTION_ORDER)[number];

export interface Fragment {
  /** Repository-relative path; the assembler sorts within a section by it. */
  path: string;
  section: Section;
  text: string;
  migration?: string;
}

export interface Change {
  /** `A`, `M`, `D`, `R…` from `git diff --name-status`. */
  status: string;
  /** The path after the change; for a rename, the new path. */
  path: string;
  /** The path before the change, for a rename or a copy. */
  from?: string;
}

/**
 * `git diff --name-status -z` output as changes. NUL separates every field,
 * and git does not quote or escape a path in this form: a non-ASCII name such
 * as `src/é.ts` arrives as itself, where the line form writes `"src/\303\251.ts"`
 * and no rule would see the `src/` prefix. A rename or copy writes
 * `R100<TAB>old<TAB>new` in the line form; here it is `R100\0old\0new\0`, and
 * the new path decides the rules while both are kept.
 */
export function parseNameStatus(output: string): Change[] {
  const fields = output.split("\0");
  if (fields[fields.length - 1] === "") fields.pop();
  const changes: Change[] = [];
  for (let index = 0; index < fields.length; ) {
    const status = fields[index++]!;
    if (status === "") throw new Error(`unexpected empty status in git diff output: ${JSON.stringify(output)}`);
    const first = fields[index++];
    if (first === undefined) throw new Error(`unexpected git diff entry: ${JSON.stringify(output)}`);
    if (status.startsWith("R") || status.startsWith("C")) {
      const second = fields[index++];
      if (second === undefined) throw new Error(`unexpected git diff rename: ${JSON.stringify(output)}`);
      changes.push({ status, from: first, path: second });
    } else {
      changes.push({ status, path: first });
    }
  }
  return changes;
}

const isFragment = (path: string): boolean => path.startsWith(`${FRAGMENT_DIR}/`) && path.endsWith(".md");

const HEADER = /^(Section|Migration):\s*(.*)$/;

/** Parse one fragment. Throws with the path and the reason on anything unexpected. */
export function parseFragment(path: string, source: string): Fragment {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let section: Section | undefined;
  let migration: string | undefined;
  let index = 0;
  for (; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.trim() === "") break;
    const header = HEADER.exec(line);
    if (!header) throw new Error(`${path}: expected "Section:" or "Migration:" on line ${index + 1}, got ${JSON.stringify(line)}`);
    const [, key, value] = header as unknown as [string, "Section" | "Migration", string];
    if (key === "Section") {
      if (section !== undefined) throw new Error(`${path}: Section is written twice`);
      if (!(SECTION_ORDER as readonly string[]).includes(value.trim())) {
        throw new Error(`${path}: Section must be one of ${SECTION_ORDER.join(", ")}, got ${JSON.stringify(value.trim())}`);
      }
      section = value.trim() as Section;
    } else {
      if (migration !== undefined) throw new Error(`${path}: Migration is written twice`);
      if (value.trim() === "") throw new Error(`${path}: Migration is empty; omit the line instead`);
      migration = value.trim();
    }
  }
  if (section === undefined) throw new Error(`${path}: no Section line`);
  if (lines[index]?.trim() !== "" && index < lines.length) throw new Error(`${path}: headers must be followed by a blank line`);
  const body = lines.slice(index + 1).join("\n").trim();
  if (body === "") throw new Error(`${path}: the bullet text is empty`);
  if (body.startsWith("-") || body.startsWith("* ")) throw new Error(`${path}: the bullet text starts with a list marker; the assembler adds it`);
  if (/\n\s*\n/.test(body)) throw new Error(`${path}: one paragraph per fragment; split it into two fragments instead`);
  return { path, section, text: body, ...(migration === undefined ? {} : { migration }) };
}

const displayNames: Readonly<Record<string, string>> = {
  datepicker: "Date picker",
  drawer: "Navigation drawer",
  fab: "FAB",
  "extended-fab": "Extended FAB",
  "fab-menu": "FAB menu",
  timepicker: "Time picker",
};
// "Components" is a core change every component receives (the lifecycle, the element base).
const extraScopes = ["Components", "Themes", "SSR", "Shapes"] as const;
const componentScopes = new Map<string, string>();
for (const entry of readdirSync(new URL("../src/components/", import.meta.url), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const { name } = entry;
  componentScopes.set(name, displayNames[name] ?? name[0]!.toUpperCase() + name.slice(1).replaceAll("-", " "));
}
for (const scope of extraScopes) componentScopes.set(scope.toLowerCase(), scope);
const componentNames = new Set([...componentScopes.values()]);
export const MAX_ENTRY_LENGTH = 160;

export interface ChangelogEntry {
  type: Section;
  component: string;
  summary: string;
  pr: number;
}

/** Validate the public bullet and expose its fields for the release index. */
export function fragmentEntry({ path, section, text, migration }: Fragment): ChangelogEntry {
  if (text.includes("\n") || migration !== undefined) {
    throw new Error(`${path}: use one line and put migration instructions in the entry`);
  }
  if ([...text].length + 2 > MAX_ENTRY_LENGTH) {
    throw new Error(`${path}: the bullet exceeds ${MAX_ENTRY_LENGTH} characters, including the list marker`);
  }
  const heading = /^\*\*([^*]+)\*\*: (.+)$/.exec(text);
  if (!heading || !componentNames.has(heading[1]!)) {
    throw new Error(`${path}: start with a known component from src/components, such as **Button**:`);
  }
  const reference = /^(.+) \(#([1-9]\d*)\)$/.exec(heading[2]!);
  if (!reference || !Number.isSafeInteger(Number(reference[2]))) {
    throw new Error(`${path}: end with a pull request or issue number, such as (#123)`);
  }
  const summary = reference[1]!;
  if ((section === "Deprecated" || section === "Removed") && !/\bUse .+ instead\.$/.test(summary)) {
    throw new Error(`${path}: name the replacement with “Use X instead.”`);
  }
  return { type: section, component: heading[1]!, summary, pr: Number(reference[2]) };
}

const TITLE_SECTIONS: Readonly<Record<string, Section>> = {
  feat: "Added",
  fix: "Fixed",
  perf: "Changed",
  refactor: "Changed",
  revert: "Changed",
  chore: "Changed",
  docs: "Changed",
  test: "Changed",
  ci: "Changed",
  build: "Changed",
  style: "Changed",
  security: "Security",
};

/**
 * One shared note derivation for the pull request check and the release
 * assembly: a conventional title (`fix(menu): …`, `feat(button)!: …`) becomes
 * one fragment for the title's component. Throws when it cannot be derived.
 */
function componentFromSourcePaths(paths: readonly string[]): string | undefined {
  if (paths.length === 0) return undefined;
  const names = new Set<string>();
  for (const path of paths) {
    const match =
      /^src\/components\/([^/]+)\//.exec(path) ??
      /^src\/styles\/components\/_([^/]+)\.scss$/.exec(path) ??
      /^src\/styles\/elements\/_?([^/]+)\.scss$/.exec(path) ??
      /^src\/elements\/([^/]+)\.ts$/.exec(path);
    const name = match?.[1];
    if (name && componentScopes.has(name)) names.add(componentScopes.get(name)!);
  }
  if (names.size === 1) return [...names][0];
  return "Components";
}

export function fragmentFromPullRequestTitle(title: string, pr: number, srcPaths: readonly string[] = []): Fragment {
  const trimmed = title.trim();
  if (/[\r\n]/.test(trimmed)) throw new Error("the pull request title must be one line");
  const match = /^([a-zA-Z]+)(?:\(([^()]+)\))?(!)?: (.+)$/.exec(trimmed);
  if (!match) throw new Error(`title ${JSON.stringify(trimmed)} is not conventional (like "fix(menu): the menu reopens")`);
  const type = match[1]!.toLowerCase();
  if (!Object.hasOwn(TITLE_SECTIONS, type)) throw new Error(`title type ${JSON.stringify(type)} has no changelog section`);
  if (!Number.isSafeInteger(pr) || pr <= 0) throw new Error(`pull request number ${JSON.stringify(pr)} is invalid`);
  const scope = match[2]?.trim().toLowerCase();
  const component = scope ? componentScopes.get(scope) : undefined;
  const derivedComponent = component ?? componentFromSourcePaths(srcPaths);
  if (!derivedComponent) throw new Error(`title scope ${JSON.stringify(scope ?? "")} is not a component and no changed src/ path names one`);
  const breaking = Boolean(match[3]);
  const section = breaking ? "Changed" : TITLE_SECTIONS[type]!;
  let summary = match[4]!.trim();
  if (!summary) throw new Error("title summary is empty");
  const suffix = ` (#${pr})`;
  if (summary.endsWith(suffix)) summary = summary.slice(0, -suffix.length).trimEnd();
  if (!summary) throw new Error("title summary is empty");
  const fragment: Fragment = { path: `.changes/pull-request-${pr}.md`, section, text: `**${derivedComponent}**: ${summary}${suffix}` };
  fragmentEntry(fragment);
  return fragment;
}

const byPath = (a: Fragment, b: Fragment): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** The grouped `###` blocks for a set of fragments, without a version heading. */
const renderedBullet = (fragment: Fragment): string => {
  const text = fragment.text.split("\n").join("\n  ");
  return `- ${text}${fragment.migration === undefined ? "" : ` Migration: ${fragment.migration}`}`;
};

export function renderSection(fragments: readonly Fragment[]): string {
  const grouped = new Map<Section, Fragment[]>();
  for (const fragment of fragments) {
    const list = grouped.get(fragment.section) ?? [];
    list.push(fragment);
    grouped.set(fragment.section, list);
  }
  const blocks: string[] = [];
  for (const section of SECTION_ORDER) {
    const list = grouped.get(section);
    if (list === undefined || list.length === 0) continue;
    const bullets = [...list].sort(byPath).map(renderedBullet);
    blocks.push(`### ${section}\n\n${bullets.join("\n")}`);
  }
  return blocks.join("\n\n");
}

export const CHANGELOG_JSON = "changelog.json";

function indexedRelease(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  return major > 3 || (major === 3 && (minor > 17 || (minor === 17 && patch >= 3)));
}

/** Read the same section that ships in Markdown, in its existing order. */
export function changelogJson(changelog: string, version: string): string {
  const lines = changelog.split("\n");
  const prefix = `## [${version}] - `;
  const start = lines.findIndex(line => line.startsWith(prefix));
  const date = lines[start]?.slice(prefix.length);
  if (date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`CHANGELOG.md: missing dated section for ${version}`);
  }
  let section: Section | undefined;
  const entries: ChangelogEntry[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.startsWith("## [") || /^\[[^\]]+\]: /.test(line)) break;
    if (line.startsWith("### ")) {
      section = SECTION_ORDER.find(type => line === `### ${type}`);
      if (section === undefined) throw new Error(`CHANGELOG.md:${index + 1}: unknown section ${line}`);
    } else if (line.startsWith("- ") && section !== undefined) {
      entries.push(fragmentEntry({ path: `CHANGELOG.md:${index + 1}`, section, text: line.slice(2) }));
    } else if (section !== undefined && line.trim() && !line.startsWith("Size: ")) {
      throw new Error(`CHANGELOG.md:${index + 1}: expected a one-line changelog entry`);
    }
  }
  if (entries.length === 0) throw new Error(`CHANGELOG.md: no entries for ${version}`);
  return `${JSON.stringify({ version, date, entries }, null, 2)}\n`;
}

/** The latest released `## [x.y.z]` heading in the file, for the comparison links. */
export function latestVersion(changelog: string): string | undefined {
  for (const line of changelog.split("\n")) {
    const heading = /^## \[(\d+\.\d+\.\d+(?:-next\.\d+)?)\]/.exec(line);
    if (heading) return heading[1];
  }
  return undefined;
}

/** Entries of released sections: dated version headings only, whole rendered bullets with their continuation lines. */
function releasedBulletEntries(changelog: string): Set<string> {
  const entries = new Set<string>();
  for (const block of changelogBlocks(changelog).sections) {
    const heading = block.content.slice(0, block.content.indexOf("\n"));
    if (!/^## \[\d+\.\d+\.\d+(?:-next\.\d+)?\] - \d{4}-\d{2}-\d{2}$/.test(heading)) continue;
    let current: string[] | undefined;
    for (const line of block.content.split("\n").slice(1)) {
      if (line.startsWith("- ")) {
        if (current) entries.add(current.join("\n"));
        current = [line];
      } else if (current && line.startsWith("  ")) {
        current.push(line);
      } else if (current) {
        entries.add(current.join("\n"));
        current = undefined;
      }
    }
    if (current) entries.add(current.join("\n"));
  }
  return entries;
}

export type Assembly = {
  changelog: string;
  section: string;
  json?: string;
  /** Fragment paths already present in an earlier dated section; the caller deletes them with the rest. */
  skipped: string[];
};

/**
 * Insert the assembled section after `## [Unreleased]` and move the comparison
 * links: `[Unreleased]` against the new version, a new entry for it against the
 * previous one. Pure; the caller writes the file and deletes the fragments.
 * A fragment whose exact rendered entry already appears in an earlier dated
 * section is skipped (so a forward-port cannot repeat a released entry) and
 * reported in `skipped`, so the caller consumes it with the others.
 */
export function assemble(
  changelog: string,
  fragments: readonly Fragment[],
  version: string,
  date: string,
): Assembly {
  if (fragments.length === 0) throw new Error(`${FRAGMENT_DIR}/ has no fragments to assemble`);
  if (!/^\d+\.\d+\.\d+(?:-next\.\d+)?$/.test(version)) throw new Error(`not a version: ${JSON.stringify(version)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`not a date (YYYY-MM-DD): ${JSON.stringify(date)}`);
  if (new RegExp(`^## \\[${version.replace(/\./g, "\\.")}\\]`, "m").test(changelog)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}`);
  }
  const lines = changelog.split("\n");
  const unreleased = lines.findIndex(line => line === "## [Unreleased]");
  if (unreleased === -1) throw new Error("CHANGELOG.md has no ## [Unreleased] heading");
  const previous = latestVersion(changelog);
  if (previous === undefined) throw new Error("CHANGELOG.md has no released section to compare against");
  const released = releasedBulletEntries(changelog);
  const kept: Fragment[] = [];
  const skipped: string[] = [];
  for (const fragment of fragments) {
    if (released.has(renderedBullet(fragment))) skipped.push(fragment.path);
    else kept.push(fragment);
  }
  if (kept.length === 0) {
    throw new Error(`${FRAGMENT_DIR}/ has no new fragments to assemble; ${skipped.length} already appear in CHANGELOG.md`);
  }
  const indexRelease = indexedRelease(version);
  if (indexRelease) {
    for (const fragment of kept) fragmentEntry(fragment);
  }
  const section = renderSection(kept);
  lines.splice(unreleased + 1, 0, "", `## [${version}] - ${date}`, "", section);

  const link = (name: string): number => lines.findIndex(line => line.startsWith(`[${name}]: `));
  const unreleasedLink = link("Unreleased");
  if (unreleasedLink !== -1) {
    lines[unreleasedLink] = `[Unreleased]: https://github.com/floor/material/compare/v${version}...HEAD`;
    const previousLink = link(previous);
    const at = previousLink === -1 ? unreleasedLink + 1 : previousLink;
    lines.splice(at, 0, `[${version}]: https://github.com/floor/material/compare/v${previous}...v${version}`);
  } else {
    lines.push("", `[Unreleased]: https://github.com/floor/material/compare/v${version}...HEAD`);
    lines.push(`[${version}]: https://github.com/floor/material/compare/v${previous}...v${version}`);
  }
  const updated = lines.join("\n");
  return indexRelease
    ? { changelog: updated, section, json: changelogJson(updated, version), skipped }
    : { changelog: updated, section, skipped };
}

/** Fragments are consumed under the release branch; other branches keep them. */
const isChangelogStyleBranch = (branch: string): boolean =>
  branch === "docs/changelog-style" || branch === "refs/heads/docs/changelog-style";
const isReleaseBranch = (branch: string): boolean => branch === "release" || branch.startsWith("release/") || branch.startsWith("refs/heads/release/");
const isReleasePullRequest = (branch: string, baseRef: string | undefined, labels: string | undefined): boolean =>
  isReleaseBranch(branch) || (baseRef === "main" && branch === "next") ||
  (baseRef === "main" && (labels ?? "").split(",").some(label => label.trim() === "release"));

/** Previous release tag in a CHANGELOG comparison link, e.g. v3.23.15 for 3.24.0. */
export function previousReleaseTag(changelog: string, version: string): string | undefined {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `^\\[${escaped}\\]: https://github\\.com/floor/material/compare/v(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)\\.\\.\\.v${escaped}\\s*$`,
    "m",
  ).exec(changelog);
  return match?.[1] ? `v${match[1]}` : undefined;
}

interface ReleaseCommit {
  sha: string;
  email: string;
  name: string;
}

async function releaseCreditErrors(head: string): Promise<string[]> {
  let version: string;
  try {
    const pkg = JSON.parse(await git(["show", `${head}:package.json`])) as { version?: unknown };
    if (typeof pkg.version !== "string") return [];
    version = pkg.version;
  } catch {
    return [];
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) return [];
  const changelog = await git(["show", `${head}:CHANGELOG.md`]);
  let section: string;
  try {
    section = changelogSection(changelog, version);
  } catch {
    // Missing or empty sections are reported by the release rehearsal.
    return [];
  }
  const previous = previousReleaseTag(changelog, version);
  if (!previous) return [];
  const raw = await git(["log", `${previous}..${head}`, "--format=%H%x09%ae%x09%an%x00"]);
  const commits: ReleaseCommit[] = raw.split("\0").map(record => record.trim()).filter(Boolean).map(record => {
    const [sha = "", email = "", ...name] = record.split("\t");
    return { sha, email, name: name.join("\t") };
  });
  const handles = await handlesFromCommitAuthors(commits, githubCreditApi().commitAuthor);
  return outsideCreditErrors(section, version, handles);
}

type MainSync = {
  allowChangelog: boolean;
  consumedFragments: ReadonlySet<string>;
  sourcePaths: ReadonlySet<string>;
  handResolved: ReadonlySet<string>;
};

export const touchedPaths = (changes: readonly Change[]) =>
  changes.flatMap(change => change.from === undefined ? [change.path] : [change.from, change.path]);

export interface ChangeSet {
  branch: string;
  changes: readonly Change[];
  /** Fragment sources by path, for every fragment the change adds or edits. */
  fragments: ReadonlyMap<string, string>;
  mainSync?: MainSync;
}

/** The rules a pull request's diff must satisfy. Returns one message per failure. */
export function lintChanges({ branch, changes, fragments, mainSync }: ChangeSet): string[] {
  const errors: string[] = [];
  // A rename touches both names: a move out of src/ still changed src code,
  // and a move onto CHANGELOG.md is still a direct changelog edit.
  const touched = touchedPaths(changes);
  const removedFragment = changes.find(change =>
    (change.status.startsWith("D") && isFragment(change.path) && !mainSync?.consumedFragments.has(change.path)) ||
    (change.status.startsWith("R") && change.from !== undefined && isFragment(change.from)));
  const release = isReleaseBranch(branch);
  // Edited fragments matter as much as added ones: assembly parses what is on
  // disk, so a malformed edit must fail here rather than in the release.
  for (const [path, source] of fragments) {
    try {
      fragmentEntry(parseFragment(path, source));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (release) return errors;
  if (touched.includes("CHANGELOG.md") && !isChangelogStyleBranch(branch) && !mainSync?.allowChangelog) {
    errors.push("CHANGELOG.md: a pull request adds .changes/<slug>.md instead; only release/* branches edit CHANGELOG.md");
  }
  if (removedFragment) {
    errors.push(`${removedFragment.from ?? removedFragment.path}: fragments are deleted by the release assembler, not by a pull request`);
  }
  return errors;
}

// The ranges include their terminating newlines so the expected import
// retains the exact spacing and bytes of both parents.
type ChangelogBlock = { version: string; start: number; content: string };

function changelogBlocks(text: string): { sections: ChangelogBlock[]; links: ChangelogBlock[] } {
  const linkMarker = text.lastIndexOf("\n[Unreleased]: ");
  const linkStart = linkMarker < 0 ? text.length : linkMarker + 1;
  const headings = [...text.slice(0, linkStart).matchAll(/^## \[([^\]\n]+)\](?: - \d{4}-\d{2}-\d{2})?\n/gm)];
  const sections = headings.map((heading, index) => ({
    version: heading[1]!,
    start: heading.index,
    content: text.slice(heading.index, headings[index + 1]?.index ?? linkStart),
  }));
  const links = [...text.slice(linkStart).matchAll(/^\[([^\]\n]+)\]: [^\n]+(?:\n|$)/gm)].map(link => ({
    version: link[1]!,
    start: linkStart + link.index,
    content: link[0],
  }));
  return { sections, links };
}

function versionParts(version: string): number[] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-next\.(\d+))?$/.exec(version);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? Infinity : Number(match[4])];
}

function compareVersions(left: readonly number[], right: readonly number[]): number {
  for (let index = 0; index < left.length; index++) {
    if (left[index]! > right[index]!) return 1;
    if (left[index]! < right[index]!) return -1;
  }
  return 0;
}

function releaseInsertionPoint(blocks: readonly ChangelogBlock[], version: readonly number[]): number {
  const older = blocks.find(block => {
    const current = versionParts(block.version);
    return current !== undefined && compareVersions(version, current) > 0;
  });
  if (older) return older.start;
  const last = blocks.at(-1)!;
  return last.start + last.content.length;
}

function importsReleasedSections(base: string, head: string, main: string): ChangelogBlock[] | undefined {
  const before = changelogBlocks(base);
  const proposed = changelogBlocks(head);
  const released = changelogBlocks(main);
  const existing = new Set([...before.sections, ...before.links].map(block => block.version));
  const requested = new Set(proposed.sections.map(block => block.version));
  const unreleased = before.links.find(block => block.version === "Unreleased");
  if (!before.sections.some(block => block.version === "Unreleased") || !unreleased) return undefined;

  const newSections = released.sections
    .filter(({ version }) => /^\d+\.\d+\.\d+$/.test(version) && !existing.has(version) && requested.has(version))
    .map(section => ({ section, version: versionParts(section.version)! }))
    .sort((left, right) => compareVersions(right.version, left.version));
  const insertions = new Map<number, string>();
  const insert = (at: number, content: string) => insertions.set(at, (insertions.get(at) ?? "") + content);
  for (const { section, version } of newSections) {
    const link = released.links.find(block => block.version === section.version);
    if (!link) return undefined;
    insert(releaseInsertionPoint(before.sections, version), section.content);
    insert(releaseInsertionPoint(before.links, version), link.content);
  }

  // Copy only the imported blocks. Existing sections, headings and links
  // keep their bytes and their positions relative to one another.
  for (const [at, content] of [...insertions].sort(([left], [right]) => right - left)) {
    base = base.slice(0, at) + content + base.slice(at);
  }
  const imported = newSections.map(({ section }) => section);
  if (head === base) return imported;

  // A sync can preserve the original comparison (e.g. on a preview branch)
  // or advance it to the newest stable release actually imported by this merge.
  const latest = imported[0]?.version;
  if (!latest) return undefined;
  const linkStart = base.lastIndexOf("\n[Unreleased]: ") + 1;
  const advanced = unreleased.content.replace(
    /^(\[Unreleased\]: https:\/\/github\.com\/floor\/material\/compare\/v)\d+\.\d+\.\d+(?:-next\.\d+)?(?=\.\.\.HEAD\n?$)/,
    (_match, prefix: string) => prefix + latest,
  );
  const withAdvancedLink = base.slice(0, linkStart) + advanced + base.slice(linkStart + unreleased.content.length);
  return head === withAdvancedLink ? imported : undefined;
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

const fragmentFiles = async (): Promise<string[]> =>
  (await readdir(FRAGMENT_DIR).catch(() => [] as string[])).filter(name => name.endsWith(".md")).sort();

const readFragments = async (): Promise<Fragment[]> =>
  Promise.all((await fragmentFiles()).map(async name => {
    const path = join(FRAGMENT_DIR, name);
    return parseFragment(path, await readFile(path, "utf8"));
  }));

export interface PullRequestNoteReport {
  number: number;
  merge: string;
  title: string;
  outcome: "note-file" | "derived" | "skipped" | "cannot-derive";
  reason?: string;
  fragment?: Fragment;
}

export function fragmentReferenceNumbers(text: string): number[] {
  const refs = new Set<number>();
  for (const match of text.matchAll(/\(#([1-9]\d*)\)/g)) {
    const n = Number(match[1]);
    if (Number.isSafeInteger(n) && n > 0) refs.add(n);
  }
  return [...refs].sort((a, b) => a - b);
}

/**
 * Fragment files in `changes` that actually cover one of `references`:
 * added/copied fragments always count; modified/renamed fragments count only
 * when their content references one of `references` (PR or closed issue).
 */
export async function coveringNotePaths(
  changes: readonly Change[],
  references: readonly number[],
  readText: (path: string) => Promise<string | undefined>,
): Promise<string[]> {
  const refSet = new Set(references);
  const covered: string[] = [];
  for (const change of changes) {
    if (change.status.startsWith("D") || !isFragment(change.path)) continue;
    if (change.status.startsWith("A") || change.status.startsWith("C")) {
      covered.push(change.path);
      continue;
    }
    if (refSet.size === 0) continue;
    const text = await readText(change.path);
    if (text === undefined) continue;
    try {
      const parsed = parseFragment(change.path, text);
      if (fragmentReferenceNumbers(parsed.text).some(ref => refSet.has(ref))) {
        covered.push(change.path);
      }
    } catch {
      // Malformed fragment cannot prove coverage.
    }
  }
  return covered;
}

/** Find a valid `.changes/*.md` fragment at `ref` whose text cites any number in `references`. */
export async function findMatchingNoteInRef(
  cwd: string,
  ref: string,
  references: readonly number[],
): Promise<{ path: string; content: string; fragment: Fragment } | null> {
  if (references.length === 0) return null;
  const refSet = new Set(references);
  const raw = await git(["ls-tree", "-r", "--name-only", "-z", ref, "--", FRAGMENT_DIR], { cwd, allowExitOne: true });
  const paths = raw.split("\0").filter(p => isFragment(p)).sort();
  for (const path of paths) {
    const content = await git(["show", `${ref}:${path}`], { cwd, allowExitOne: true });
    if (!content) continue;
    try {
      const fragment = parseFragment(path, content);
      if (fragmentReferenceNumbers(fragment.text).some(r => refSet.has(r))) {
        return { path, content, fragment };
      }
    } catch {
      // Ignore unrelated legacy/malformed fragments when searching by reference.
    }
  }
  return null;
}

async function noteFragmentsByPullRequest(root: string): Promise<Map<number, string[]>> {
  const directory = join(root, FRAGMENT_DIR);
  const names = (await readdir(directory).catch(() => [] as string[])).filter(name => name.endsWith(".md")).sort();
  const byPullRequest = new Map<number, string[]>();
  for (const name of names) {
    const path = `${FRAGMENT_DIR}/${name}`;
    const fragment = parseFragment(path, await readFile(join(directory, name), "utf8"));
    for (const pr of fragmentReferenceNumbers(fragment.text)) {
      const paths = byPullRequest.get(pr) ?? [];
      paths.push(path);
      byPullRequest.set(pr, paths);
    }
  }
  return byPullRequest;
}

const CLOSING_ISSUE_PATTERN = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s*#([1-9]\d*)\b/gi;

export function closedIssueNumbers(text: string): number[] {
  const issues = new Set<number>();
  for (const match of text.matchAll(CLOSING_ISSUE_PATTERN)) {
    const issue = Number(match[1]);
    if (Number.isSafeInteger(issue) && issue > 0) issues.add(issue);
  }
  return [...issues].sort((a, b) => a - b);
}

/** Read-only per-merge report for the derived notes of the first-parent pull requests since the last release. */
export async function pullRequestNoteReport(root: string, changelog: string): Promise<PullRequestNoteReport[]> {
  const previous = latestVersion(changelog);
  if (!previous) return [];
  const tag = await git(["rev-parse", "--verify", "--quiet", `refs/tags/v${previous}^{commit}`], { cwd: root, allowExitOne: true });
  const since = tag.trim() || (await git(["log", "-1", "--format=%H", "--", "CHANGELOG.md"], { cwd: root, allowExitOne: true })).trim();
  const range = since ? `${since}..HEAD` : "HEAD";
  const raw = await git(["log", "--merges", "--first-parent", "--format=%H%x00%P%x00%s%x00%b%x1e", range], { cwd: root, encoding: "utf8" });
  const existingNotes = await noteFragmentsByPullRequest(root);
  const derivedByReference = new Map<number, number>();
  const report: PullRequestNoteReport[] = [];
  for (const record of raw.split("\x1e")) {
    const entry = record.replace(/^\n+/, "");
    if (!entry.trim()) continue;
    const [sha = "", parents = "", subject = "", ...rest] = entry.split("\0");
    const body = rest.join("\0");
    const match = /^Merge pull request #([1-9]\d*)(?::\s*(.+)|\s+from\s+(\S+))?$/.exec(subject.trim());
    const firstParent = parents.split(/\s+/).filter(Boolean)[0];
    if (!firstParent) {
      report.push({ number: 0, merge: sha, title: subject.trim(), outcome: "cannot-derive", reason: `merge commit ${sha.slice(0, 12)} (${JSON.stringify(subject.trim())}) has no first parent` });
      continue;
    }
    const changes = parseNameStatus(await git(["diff", "--name-status", "-z", firstParent, sha], { cwd: root, encoding: "utf8" }));
    const touched = touchedPaths(changes);
    const srcPaths = touched.filter(path => path.startsWith("src/"));
    if (!match) {
      if (srcPaths.length === 0) {
        report.push({ number: 0, merge: sha, title: subject.trim(), outcome: "skipped", reason: "no src/ change" });
        continue;
      }
      report.push({ number: 0, merge: sha, title: subject.trim(), outcome: "cannot-derive", reason: `merge commit ${sha.slice(0, 12)} (${JSON.stringify(subject.trim())}) has no readable pull request` });
      continue;
    }
    const number = Number(match[1]);
    const branch = match[3] ?? "";
    const title = (match[2]?.trim() || body.split(/\r?\n/).map(line => line.trim()).find(Boolean) || "").trim();
    let effectiveSrcPaths = srcPaths;
    const isForwardMergeBranch = branch.startsWith("forward-merge/") || branch.includes("/forward-merge/");
    if (effectiveSrcPaths.length > 0) {
      const mainSync = await verifyMainSync(firstParent, sha, changes, touched, [], root, { allowMergedPrTip: true });
      if (typeof mainSync === "object") {
        effectiveSrcPaths = effectiveSrcPaths.filter(path => !mainSync.sourcePaths.has(path));
        if (effectiveSrcPaths.length === 0) {
          report.push({ number, merge: sha, title, outcome: "skipped", reason: "forward-merge" });
          continue;
        }
      } else if (isForwardMergeBranch) {
        report.push({ number, merge: sha, title, outcome: "skipped", reason: "forward-merge" });
        continue;
      }
    } else if (isForwardMergeBranch) {
      report.push({ number, merge: sha, title, outcome: "skipped", reason: "forward-merge" });
      continue;
    }
    if (effectiveSrcPaths.length === 0) {
      report.push({ number, merge: sha, title, outcome: "skipped", reason: "no src/ change" });
      continue;
    }
    const mergedMessages = await git(["log", "--format=%B", `${firstParent}..${sha}`], { cwd: root, encoding: "utf8" });
    const closedIssues = closedIssueNumbers(`${subject}\n${body}\n${mergedMessages}`);
    const references = [number, ...closedIssues];
    const noteFiles = await coveringNotePaths(
      changes,
      references,
      (path) => git(["show", `${sha}:${path}`], { cwd: root }).catch(() => undefined),
    );
    for (const ref of references) {
      for (const path of existingNotes.get(ref) ?? []) {
        if (!noteFiles.includes(path)) noteFiles.push(path);
      }
    }
    if (noteFiles.length > 0) {
      report.push({ number, merge: sha, title, outcome: "note-file", reason: noteFiles.join(", ") });
      continue;
    }
    const releasedRef = references.find(ref =>
      new RegExp(`\\(#${ref}\\)|(?:^|[^0-9])#${ref}(?:[^0-9]|$)`).test(changelog));
    if (releasedRef !== undefined) {
      report.push({ number, merge: sha, title, outcome: "skipped", reason: `already in CHANGELOG.md (#${releasedRef})` });
      continue;
    }
    const duplicateRef = references.find(ref => derivedByReference.has(ref));
    if (duplicateRef !== undefined) {
      report.push({ number, merge: sha, title, outcome: "skipped", reason: `already covered by #${derivedByReference.get(duplicateRef)}` });
      continue;
    }
    if (!title) {
      report.push({ number, merge: sha, title, outcome: "cannot-derive", reason: `pull request #${number} has no readable title` });
      continue;
    }
    try {
      const fragment = fragmentFromPullRequestTitle(title, number, effectiveSrcPaths);
      for (const ref of references) derivedByReference.set(ref, number);
      report.push({ number, merge: sha, title, outcome: "derived", fragment });
    } catch (error) {
      report.push({ number, merge: sha, title, outcome: "cannot-derive", reason: `pull request #${number} (merge ${sha.slice(0, 12)}, title ${JSON.stringify(title)}) cannot get a changelog note: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  return report;
}

/** The derived notes of merged pull requests since the last release with a src/ change and no fragment. */
export async function derivedPullRequestFragments(root: string, changelog: string): Promise<Fragment[]> {
  const report = await pullRequestNoteReport(root, changelog);
  const failed = report.find(entry => entry.outcome === "cannot-derive");
  if (failed) throw new Error(failed.reason ?? `pull request #${failed.number} cannot get a changelog note`);
  return report.flatMap(entry => entry.outcome === "derived" && entry.fragment ? [entry.fragment] : []);
}

async function assembleCommand(version: string | undefined, date: string | undefined): Promise<void> {
  if (version === undefined || date === undefined) throw new Error("usage: bun run changelog:assemble <version> <YYYY-MM-DD>");
  const fragments = await readFragments();
  const changelog = await readFile("CHANGELOG.md", "utf8");
  const derived = await derivedPullRequestFragments(".", changelog);
  const all = [...fragments, ...derived];
  const result = assemble(changelog, all, version, date);
  await writeFile("CHANGELOG.md", result.changelog);
  if (result.json !== undefined) await writeFile(CHANGELOG_JSON, result.json);
  for (const fragment of fragments) await rm(fragment.path);
  console.log(result.section);
  console.log(`\nAssembled ${all.length - result.skipped.length} fragment(s) into ${version}${result.skipped.length ? ` (skipped ${result.skipped.length} already released: ${result.skipped.join(", ")})` : ""}; deleted ${fragments.map(fragment => fragment.path).join(", ") || "no files"}.`);
}

async function git(args: string[], options: { encoding?: BufferEncoding; allowExitOne?: boolean; cwd?: string } = {}): Promise<string> {
  const child = Bun.spawn(["git", ...args], { cwd: options.cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0 && !(code === 1 && options.allowExitOne)) {
    throw new Error(`git ${args.join(" ")} failed: ${stderr.trim()}`);
  }
  return Buffer.from(stdout).toString(options.encoding ?? "utf8");
}

async function treeEntries(ref: string, path: string, cwd?: string): Promise<Map<string, string>> {
  const entries = await git(["ls-tree", "-r", "--full-tree", "-z", ref, "--", path], { cwd });
  const files = new Map<string, string>();
  for (const entry of entries.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    // Include the mode with the blob ID so a mode change needs review too.
    files.set(entry.slice(tab + 1), entry.slice(0, tab));
  }
  return files;
}

async function verifySourceImports(common: string, base: string, head: string, main: string, touched: readonly string[], declarations: readonly string[], cwd?: string) {
  const mainChanges = parseNameStatus(await git(["diff", "--name-status", "-z", common, main], { cwd }));
  const mainPaths = new Set(touchedPaths(mainChanges));
  const relevant = [...new Set(touched)].filter(path => path.startsWith("src/") && mainPaths.has(path));
  const sourcePaths = new Set<string>();
  const handResolved = new Set<string>();
  if (relevant.length === 0) return { sourcePaths, handResolved };

  const [merge, headEntries, mainEntries] = await Promise.all([
    git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", base, main], { cwd, allowExitOne: true }),
    treeEntries(head, "src", cwd),
    treeEntries(main, "src", cwd),
  ]);
  const [tree, ...unmerged] = merge.split("\0");
  if (!tree) throw new Error("git merge-tree did not return a tree");
  const conflicts = new Set(unmerged);
  const mergedEntries = await treeEntries(tree, "src", cwd);
  for (const path of relevant) {
    const proposed = headEntries.get(path);
    if (proposed === mainEntries.get(path) || (!conflicts.has(path) && proposed === mergedEntries.get(path))) {
      sourcePaths.add(path);
    } else {
      handResolved.add(path);
      if (declarations.includes(path)) sourcePaths.add(path);
    }
  }
  return { sourcePaths, handResolved };
}

async function verifyConsumedFragments(
  base: string, main: string, changes: readonly Change[], imported: readonly ChangelogBlock[], cwd?: string,
): Promise<Set<string>> {
  const consumed = new Set<string>();
  const deleted = changes.filter(change => change.status.startsWith("D") && isFragment(change.path));
  if (!imported.length || !deleted.length) return consumed;

  const mainEntries = await treeEntries(main, FRAGMENT_DIR, cwd);
  // A patch release cherry-picks fixes from next onto a release branch cut
  // from main (after the merge-base), so consumed fragments may exist on next
  // without existing in common. Require that main no longer carries the
  // fragment and that its exact rendered entry shipped in the imported release.
  const candidates = deleted.filter(({ path }) => !mainEntries.has(path));
  // The changelog verifier works in Latin-1 for byte-exact comparisons. Decode
  // the approved blocks here to compare them with the assembler's UTF-8 output.
  const releasedEntries = new Set<string>();
  for (const { content } of imported) {
    const groups = Buffer.from(content, "latin1").toString("utf8").split(/(?=^### )/m);
    for (const group of groups) {
      if (!group.startsWith("### ")) continue;
      const heading = group.slice(0, group.indexOf("\n"));
      for (const bullet of group.split(/(?=^- )/m).slice(1)) {
        releasedEntries.add(`${heading}\n\n${bullet.replace(/\n+$/, "")}`);
      }
    }
  }
  await Promise.all(candidates.map(async ({ path }) => {
    const source = await git(["show", `${base}:${path}`], { cwd });
    try {
      if (releasedEntries.has(renderSection([parseFragment(path, source)]))) consumed.add(path);
    } catch {
      // A malformed fragment cannot be proven to have shipped.
    }
  }));
  return consumed;
}

async function verifyMainSync(
  base: string,
  head: string,
  changes: readonly Change[],
  touched: readonly string[],
  declarations: readonly string[],
  cwd?: string,
  options?: { allowMergedPrTip?: boolean },
): Promise<MainSync | string> {
  const [, firstParent, secondParent, ...extra] = (await git(["rev-list", "--parents", "-n", "1", head], { cwd })).trim().split(" ");
  const baseOid = (await git(["rev-parse", base], { cwd })).trim();
  if (!firstParent || !secondParent || extra.length || firstParent !== baseOid) {
    return "the PR tip must be a two-parent merge with the PR base as its first parent";
  }
  const originMain = (await git(["rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { cwd, allowExitOne: true })).trim();
  const mainRef = originMain
    ? "refs/remotes/origin/main"
    : ((await git(["rev-parse", "--verify", "--quiet", "refs/heads/main^{commit}"], { cwd, allowExitOne: true })).trim() ? "refs/heads/main" : "");
  if (!mainRef) return "the second parent must be an ancestor of origin/main";
  const headAncestor = (await git(["merge-base", head, mainRef], { cwd, allowExitOne: true })).trim();
  if (headAncestor === head) return "the merge commit is already on main, not a sync from main into next";

  let mainParent = secondParent;
  const directMainAncestor = (await git(["merge-base", secondParent, mainRef], { cwd, allowExitOne: true })).trim();
  if (directMainAncestor !== secondParent) {
    if (!options?.allowMergedPrTip) return "the second parent must be an ancestor of origin/main";
    const [, prP1, prP2, ...prExtra] = (await git(["rev-list", "--parents", "-n", "1", secondParent], { cwd })).trim().split(" ");
    if (!prP1 || !prP2 || prExtra.length) return "the second parent must be an ancestor of origin/main";
    const prMainAncestor = (await git(["merge-base", prP2, mainRef], { cwd, allowExitOne: true })).trim();
    const prBaseAncestor = (await git(["merge-base", prP1, firstParent], { cwd, allowExitOne: true })).trim();
    if (prMainAncestor !== prP2 || prBaseAncestor !== prP1) {
      return "the second parent must be an ancestor of origin/main";
    }
    mainParent = prP2;
  }

  const [basePkgRaw, headPkgRaw, mainPkgRaw] = await Promise.all(
    [base, head, mainParent].map(ref => git(["show", `${ref}:package.json`], { cwd }).catch(() => "")),
  );
  if (headPkgRaw.trim() && mainPkgRaw.trim()) {
    const headVersion = (JSON.parse(headPkgRaw) as { version?: string }).version;
    const mainVersion = (JSON.parse(mainPkgRaw) as { version?: string }).version;
    const baseVersion = basePkgRaw.trim() ? (JSON.parse(basePkgRaw) as { version?: string }).version : undefined;
    if (typeof headVersion === "string" && typeof mainVersion === "string") {
      const floor = checkForwardMergeVersionFloor({
        mergedVersion: headVersion,
        mainVersion,
        nextVersion: typeof baseVersion === "string" ? baseVersion : undefined,
      });
      if (!floor.ok) return floor.reason;
    }
  }

  let imported: ChangelogBlock[] | undefined = [];
  if (touched.includes("CHANGELOG.md")) {
    // Latin-1 maps the bytes one-to-one, including UTF-8 and line endings.
    const [before, proposed, released] = await Promise.all([base, head, mainParent].map(
      ref => git(["show", `${ref}:CHANGELOG.md`], { cwd, encoding: "latin1" }),
    ));
    imported = importsReleasedSections(before!, proposed!, released!);
  }
  const common = (await git(["merge-base", base, mainParent], { cwd })).trim();
  const [consumedFragments, sourceImports] = await Promise.all([
    verifyConsumedFragments(base, mainParent, changes, imported ?? [], cwd),
    verifySourceImports(common, base, head, mainParent, touched, declarations, cwd),
  ]);
  return { allowChangelog: imported !== undefined, consumedFragments, ...sourceImports };
}

async function checkCommand(): Promise<void> {
  const event = process.env.GITHUB_EVENT_NAME;
  if (event !== undefined && event !== "pull_request") {
    console.log(`changelog:check: ${event}; fragments are checked on pull requests only`);
    return;
  }
  const base = process.env.CHANGELOG_BASE ?? "origin/main";
  const branch = process.env.GITHUB_HEAD_REF ?? (await git(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  const head = process.env.CHANGELOG_HEAD ?? "HEAD";
  // The pull request's own changes start at the merge base. Diffing the base
  // tip against a head that branched earlier would blame the pull request for
  // CHANGELOG.md and src/ that landed on the base afterwards.
  const mergeBase = (await git(["merge-base", base, head], { allowExitOne: true })).trim();
  if (mergeBase === "") {
    throw new Error(`changelog:check: no merge base between ${base} and ${head}`);
  }
  const changes = parseNameStatus(await git(["diff", "--name-status", "-z", mergeBase, head]));
  const touched = touchedPaths(changes);
  const changelogChanged = touched.includes("CHANGELOG.md") && !isChangelogStyleBranch(branch);
  const resolutionPrefix = "Merge-resolution: ";
  const declarations = (process.env.CHANGELOG_PR_BODY ?? "").split(/\r?\n/)
    .filter(line => line.startsWith(resolutionPrefix))
    .map(line => line.slice(resolutionPrefix.length));
  const mainSync = process.env.CHANGELOG_BASE_REF === "next" && !isReleaseBranch(branch) &&
      (changelogChanged || declarations.length > 0 || touched.some(path => path.startsWith("src/")))
    ? await verifyMainSync(base, head, changes, touched, declarations)
    : undefined;
  const fragments = new Map<string, string>();
  for (const change of changes) {
    // Every fragment that exists after the change is parsed, so an edit to an
    // existing fragment cannot pass here and break the release assembler.
    if (!change.status.startsWith("D") && isFragment(change.path)) {
      fragments.set(change.path, await git(["show", `${head}:${change.path}`]));
    }
  }
  const verified = typeof mainSync === "object" ? mainSync : undefined;
  const title = process.env.CHANGELOG_PR_TITLE?.trim() || undefined;
  const rawNumber = process.env.CHANGELOG_PR_NUMBER;
  const number = rawNumber !== undefined && /^[1-9]\d*$/.test(rawNumber.trim()) ? Number(rawNumber.trim()) : undefined;
  const errors = lintChanges({ branch, changes, fragments, mainSync: verified });
  if (changelogChanged && typeof mainSync === "string") {
    errors.push(`CHANGELOG.md: main release import rejected because ${mainSync}`);
  } else if (verified && !verified.allowChangelog) {
    errors.push("CHANGELOG.md: a main release import may only add exact stable release sections and links from its main parent, in descending version order");
  }
  for (const path of declarations) {
    if (!verified?.handResolved.has(path)) errors.push(`${resolutionPrefix}${path} does not name a hand-resolved source path`);
  }
  const prReferences = [
    ...(number !== undefined ? [number] : []),
    ...closedIssueNumbers(`${title ?? ""}\n${process.env.CHANGELOG_PR_BODY ?? ""}`),
  ];
  const covering = await coveringNotePaths(changes, prReferences, async (path) => fragments.get(path));
  const added = covering.length;
  if (!added && verified) {
    for (const path of verified.handResolved) {
      if (!verified.sourcePaths.has(path)) errors.push(`${path}: add a fragment or include "${resolutionPrefix}${path}" in the PR body`);
    }
  }
  if (isReleasePullRequest(branch, process.env.CHANGELOG_BASE_REF, process.env.CHANGELOG_PR_LABELS)) {
    errors.push(...await releaseCreditErrors(head));
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(`changelog:check: ${error}`);
    throw new Error(`${errors.length} changelog rule(s) failed`);
  }
  if (isReleaseBranch(branch)) {
    console.log(`changelog:check: release branch; ${changes.filter(change => change.path === "CHANGELOG.md").length} CHANGELOG.md change(s)`);
    return;
  }
  const srcPaths = touched.filter(path => path.startsWith("src/"));
  const needsFragment = srcPaths.some(path => !verified?.sourcePaths.has(path));
  if (needsFragment && !isReleaseBranch(branch)) {
    if (added === 0 && title !== undefined && number !== undefined) {
      try {
        const derived = fragmentFromPullRequestTitle(title, number, srcPaths);
        console.log(`changelog:check: note derived from the pull request title:`);
        console.log(`Section: ${derived.section}\n\n${derived.text}`);
        console.log(`changelog:check: 0 fragment(s); note derived from the pull request title`);
        if (!verified) return;
      } catch (error) {
        console.log(`changelog:check: warning: cannot derive the note from the pull request title ${JSON.stringify(title)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    } else if (added === 0) {
      console.log("changelog:check: warning: src/ change has no .changes/ note and no pull request title to derive one");
    } else if (title !== undefined && number !== undefined) {
      try {
        const derived = fragmentFromPullRequestTitle(title, number, srcPaths);
        for (const change of changes.filter(change => change.status.startsWith("A") && isFragment(change.path))) {
          const parsed = parseFragment(change.path, fragments.get(change.path) ?? "");
          if (parsed.section !== derived.section) {
            console.log(`changelog:check: notice: ${change.path} uses Section ${parsed.section} while the title kind is ${derived.section}; the note file wins`);
          }
        }
      } catch {
        // With a note file the title is not checked; an unreadable title is not a failure.
      }
    }
  }
  if (verified) {
    console.log(`changelog:check: verified main merge into next; ${added} fragment(s)`);
    return;
  }
  console.log(`changelog:check: ${added} fragment(s); ${changes.some(change => change.path.startsWith("src/")) ? "src/ change has one" : "no src/ change"}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "assemble") {
    await assembleCommand(args[0], args[1]);
    return;
  }
  if (command === "json") {
    const [version] = args;
    if (!version) throw new Error("usage: bun run changelog:json <version>");
    await writeFile(CHANGELOG_JSON, changelogJson(await readFile("CHANGELOG.md", "utf8"), version));
    return;
  }
  if (command === "check") {
    await checkCommand();
    return;
  }
  throw new Error("usage: bun run scripts/changelog-fragments.ts <assemble <version> <date>|json <version>|check>");
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
