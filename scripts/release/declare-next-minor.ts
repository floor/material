#!/usr/bin/env bun
/**
 * Open a `release: declare X.(Y+1).0 on next` PR after a minor release (`X.Y.0`)
 * publishes from `main`.
 *
 * Edits only the two lines of `3db4fe0ac` (`package.json` version and
 * `conformance/matrix/index.json` material version), pushes `chore/next-X.(Y+1).0`,
 * and opens a PR into `next` labelled `no-backport`. Never pushes to `next` itself.
 */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";
import { compareSemver } from "./forward-merge";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import { publishSignedBranchForWorkflow, type PublishSignedBranch } from "./signed-commits";
import { deriveMinorVersion } from "./weekly-minor";

const STABLE_VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export interface DeclareNextMinorRepoOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly nextRef: string;
  readonly publishedVersion: string;
  readonly existingTags?: readonly string[];
  readonly openDeclareBranches?: readonly string[];
  readonly push: boolean;
  /** Rewrites the release size tables in cwd and returns the Size line for the declaration commit and PR body. */
  readonly measureSize?: (
    cwd: string,
    context: { version: string; branch: string; baseTag: string | null },
  ) => Promise<{ sizeLine?: string } | void>;
  /** Publishes the declaration commit through GitHub's signing API instead of `git push`. */
  readonly publishSignedBranch?: PublishSignedBranch;
}

export type DeclareNextMinorResult =
  | {
      readonly status: "skipped";
      readonly ok: true;
      readonly skipped: true;
      readonly reason: string;
      readonly publishedVersion: string;
      readonly version?: string;
      readonly branch?: string;
    }
  | {
      readonly status: "declared";
      readonly ok: true;
      readonly skipped: false;
      readonly publishedVersion: string;
      readonly version: string;
      readonly branch: string;
      readonly pushed: boolean;
      readonly headSha: string;
      readonly prTitle: string;
      readonly prBody: string;
      readonly prLabels: readonly ["no-backport"];
    };

export function isMinorReleaseVersion(version: string): boolean {
  const match = STABLE_VERSION_PATTERN.exec(version.trim());
  return match !== null && Number(match[3]) === 0;
}

export function formatDeclareNextMinorPrBody(publishedVersion: string, nextVersion: string, sizeLine?: string): string {
  return [
    `Declares \`${nextVersion}\` on \`next\` after \`v${publishedVersion}\` published from \`main\`.`,
    "",
    "Updates only the two version declaration lines:",
    `- \`package.json\`: \`version\` -> \`${nextVersion}\``,
    `- \`conformance/matrix/index.json\`: \`material\` -> \`${nextVersion}\``,
    ...(sizeLine ? ["", sizeLine] : []),
    "",
    "**Agent:** GitHub Actions · release-declare",
    "",
  ].join("\n");
}

function replaceJsonStringField(source: string, key: string, value: string, filePath: string): string {
  const pattern = new RegExp(`^([ \\t]*"${key}"[ \\t]*:[ \\t]*)"[^"]*"`, "m");
  assert(pattern.test(source), `Could not find "${key}" field in ${filePath}`);
  return source.replace(pattern, `$1"${value}"`);
}

async function execGit(cwd: string, args: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

async function mustGit(cwd: string, args: readonly string[]): Promise<string> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

export async function runDeclareNextMinorInRepo(options: DeclareNextMinorRepoOptions): Promise<DeclareNextMinorResult> {
  const {
    cwd,
    remote,
    nextRef,
    publishedVersion,
    existingTags,
    openDeclareBranches = [],
    push,
  } = options;
  assert(STABLE_VERSION_PATTERN.test(publishedVersion), `Expected stable semver version, got ${publishedVersion}`);

  if (!isMinorReleaseVersion(publishedVersion)) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      publishedVersion,
      reason: `Patch release ${publishedVersion} does not declare a new minor version on next.`,
    };
  }

  const tags = existingTags
    ? [...existingTags]
    : (await mustGit(cwd, ["tag", "--list", "v*"])).split("\n").filter(Boolean);
  const nextMinor = deriveMinorVersion(publishedVersion, [`v${publishedVersion}`, ...tags]).version;
  const branch = `chore/next-${nextMinor}`;

  if (openDeclareBranches.includes(branch)) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      publishedVersion,
      version: nextMinor,
      branch,
      reason: `Declaration PR for ${branch} is already open; skipping without pushing.`,
    };
  }

  await mustGit(cwd, ["checkout", "--detach", nextRef]);
  const pkgPath = join(cwd, "package.json");
  const pkgRaw = await readFile(pkgPath, "utf8");
  const pkg = JSON.parse(pkgRaw) as { version?: string };
  assert(typeof pkg.version === "string", "package.json on next is missing version");

  if (compareSemver(pkg.version, nextMinor) >= 0) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      publishedVersion,
      version: nextMinor,
      branch,
      reason: `${nextRef} already declares ${pkg.version} (>= ${nextMinor}); skipping.`,
    };
  }

  await mustGit(cwd, ["checkout", "-B", branch, nextRef]);
  const baseSha = await mustGit(cwd, ["rev-parse", nextRef]);

  const updatedPkg = replaceJsonStringField(pkgRaw, "version", nextMinor, "package.json");
  await writeFile(pkgPath, updatedPkg, "utf8");

  const matrixIndexPath = join(cwd, "conformance/matrix/index.json");
  const matrixRaw = await readFile(matrixIndexPath, "utf8");
  const updatedMatrix = replaceJsonStringField(matrixRaw, "material", nextMinor, "conformance/matrix/index.json");
  await writeFile(matrixIndexPath, updatedMatrix, "utf8");

  const baseTag = await latestReleaseTag(cwd, nextRef);
  let sizeLine: string | undefined;
  if (options.measureSize) {
    const measured = await options.measureSize(cwd, { version: nextMinor, branch, baseTag });
    sizeLine = measured?.sizeLine;
  }
  const staged = ["package.json", "conformance/matrix/index.json"];
  if (options.measureSize) {
    const tablesChanged = await execGit(cwd, ["status", "--porcelain", "--", "README.md", "SIZES.md"]);
    if (tablesChanged.stdout) staged.push("README.md", "SIZES.md");
  }
  await mustGit(cwd, ["add", ...staged]);
  const prTitle = `release: declare ${nextMinor} on next`;
  await mustGit(cwd, [
    "commit",
    "-m",
    `${prTitle}\n\nAgent: GitHub Actions · release-declare`,
  ]);

  const localHeadSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  let headSha = localHeadSha;
  if (push) {
    if (options.publishSignedBranch) {
      const published = await options.publishSignedBranch({
        cwd,
        branch,
        commits: [localHeadSha],
        knownParentCommits: { [baseSha]: baseSha },
        expectedRemoteHead: null,
      });
      headSha = published.headSha;
    } else {
      await mustGit(cwd, ["push", remote, `HEAD:refs/heads/${branch}`]);
    }
  }

  return {
    status: "declared",
    ok: true,
    skipped: false,
    publishedVersion,
    version: nextMinor,
    branch,
    pushed: push,
    headSha,
    prTitle,
    prBody: formatDeclareNextMinorPrBody(publishedVersion, nextMinor, sizeLine),
    prLabels: ["no-backport"],
  };
}

async function execGh(args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`gh ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

async function main(): Promise<void> {
  const publishedVersion = process.env.RELEASE_VERSION ?? "";
  assert(STABLE_VERSION_PATTERN.test(publishedVersion), "RELEASE_VERSION must be X.Y.Z");
  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "next", "--state", "open", "--json", "number,headRefName"]),
  ) as { number: number; headRefName: string }[];
  const openDeclareBranches = openPrs.map((pr) => pr.headRefName);

  const result = await runDeclareNextMinorInRepo({
    cwd: process.cwd(),
    remote: "origin",
    nextRef: "origin/next",
    publishedVersion,
    openDeclareBranches,
    push: true,
    publishSignedBranch: publishSignedBranchForWorkflow,
    measureSize: async (cwd, context) => {
      const baseRef = context.baseTag ?? "origin/next";
      const sizeLine = await refreshReleaseSize({
        root: cwd,
        mode: "tables-and-line",
        baseRef,
        baseLabel: context.baseTag ?? "previous release",
      });
      return { sizeLine };
    },
  });

  if (result.status === "skipped") {
    console.log(result.reason);
    return;
  }

  const url = await execGh([
    "pr",
    "create",
    "--base",
    "next",
    "--head",
    result.branch,
    "--title",
    result.prTitle,
    "--body",
    result.prBody,
    "--label",
    result.prLabels.join(","),
  ]);
  console.log(`Opened declare-next-minor PR ${url} (${result.branch}) at ${result.headSha}`);
  await dispatchCiForReleaseBranch(result.branch, prNumberFromUrl(url));
  console.log(`Dispatched ci.yml on ${result.branch}`);
}

if (import.meta.main) await main();
