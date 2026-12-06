import { appendFile } from "node:fs/promises";

export const previewVersion = /^(\d+)\.(\d+)\.(\d+)-next\.(\d+)$/;
const commit = /^[0-9a-f]{40}$/;
const stableVersion = /^(\d+)\.(\d+)\.(\d+)$/;
const spacing = 4 * 60 * 60 * 1000;

interface Packument {
  time: Record<string, string>;
  versions: Record<string, { gitHead?: string }>;
  "dist-tags": { latest?: string };
}

interface PreviewTag {
  version: string;
  sha: string;
}

type Decision =
  | { mode: "skip"; reason: string }
  | { mode: "build" | "repair"; version: string; previous?: string };

export function decidePreview(options: {
  sha: string;
  version: string;
  now: Date;
  force: boolean;
  dryRun: boolean;
  packument: Packument;
  tags: PreviewTag[];
}): Decision {
  const { sha, version, now, force, dryRun, packument, tags } = options;
  const core = stableVersion.exec(version);
  if (!commit.test(sha) || !core || !Number.isFinite(now.getTime())) throw new Error("Invalid preview inputs");
  if (!packument.versions || !packument.time) throw new Error("Incomplete npm packument");

  const published = Object.entries(packument.versions)
    .filter(([name]) => previewVersion.test(name))
    .map(([name, manifest]) => {
      const time = Date.parse(packument.time[name]);
      const matchingTag = tags.find(tag => tag.version === name);
      if (!Number.isFinite(time)) throw new Error(`Missing npm publication time for ${name}`);
      return { version: name, time, sha: manifest.gitHead || matchingTag?.sha };
    })
    .sort((left, right) => right.time - left.time);

  const existing = published.find(preview => preview.sha === sha);
  if (existing) {
    if (!dryRun && tags.some(tag => tag.version === existing.version && tag.sha === sha)) {
      return {
        mode: "repair",
        version: existing.version,
        previous: published.find(preview => preview.time < existing.time)?.sha,
      };
    }
    return { mode: "skip", reason: "This revision is already on npm" };
  }
  if (tags.some(tag => tag.sha === sha)) return { mode: "skip", reason: "This revision already has a preview tag" };
  const hour = now.getUTCHours();
  if (hour >= 2 && hour < 5) return { mode: "skip", reason: "Preview quiet hours are 02:00–05:00 UTC" };
  const today = now.toISOString().slice(0, 10);
  if (published.filter(preview => new Date(preview.time).toISOString().startsWith(today)).length >= 3) {
    return { mode: "skip", reason: "Three previews already shipped today (UTC)" };
  }
  if (published[0] && !force && now.getTime() - published[0].time < spacing) {
    return { mode: "skip", reason: "The last preview shipped less than four hours ago" };
  }
  if (!dryRun) {
    const latest = stableVersion.exec(packument["dist-tags"]?.latest ?? "");
    if (!latest) throw new Error("The registry did not return a stable latest version");
    const [major, minor, patch] = latest.slice(1).map(Number);
    if (major < 3 || (major === 3 && (minor < 17 || (minor === 17 && patch < 3)))) {
      return { mode: "skip", reason: "Live previews start after 3.17.3 ships" };
    }
  }

  const prefix = `${core[1]}.${Number(core[2]) + 1}.0-next.`;
  const versions = [...published.map(preview => preview.version), ...tags.map(tag => tag.version)];
  const greatest = versions.filter(name => name.startsWith(prefix))
    .reduce((max, name) => Math.max(max, Number(name.slice(prefix.length))), 0);
  const number = greatest + 1;
  if (!Number.isSafeInteger(number)) throw new Error("Preview number exceeds the safe integer range");
  return { mode: "build", version: `${prefix}${number}`, previous: published[0]?.sha };
}

function git(cwd: string, args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return result.stdout.toString();
}

function previewTags(cwd: string): PreviewTag[] {
  return git(cwd, ["tag", "--list", "v*-next.*"]).trim().split("\n").flatMap(tag => {
    const version = tag.slice(1);
    if (!previewVersion.test(version)) return [];
    return [{ version, sha: git(cwd, ["rev-parse", `${tag}^{commit}`]).trim() }];
  });
}

function previewNotes(cwd: string, sha: string, previous: string): string {
  const paths = previous
    ? git(cwd, ["diff", "--no-renames", "--diff-filter=A", "--name-only", "-z", previous, sha, "--", ".changes"])
    : git(cwd, ["ls-tree", "-r", "--name-only", "-z", sha, "--", ".changes"]);
  const fragments = paths.split("\0").filter(path => path.endsWith(".md") && path !== ".changes/README.md")
    .map(path => git(cwd, ["show", `${sha}:${path}`]).replace(/^Section: .*\r?\n/, "").trim());
  return fragments.length ? fragments.join("\n\n") + "\n" : "No new changelog fragments since the previous release.\n";
}

export async function previewPublishingEnabled(path: string): Promise<boolean> {
  try {
    const settings = await Bun.file(path).json() as { publish?: unknown } | null;
    return settings?.publish === true;
  } catch {
    return false;
  }
}

export function previewRunFlags(publishingEnabled: boolean, trigger: string, requestedDryRun: boolean) {
  return {
    skip: !publishingEnabled && trigger === "schedule",
    dryRun: !publishingEnabled || requestedDryRun,
  };
}

async function main() {
  const { GITHUB_OUTPUT, PREVIEW_SHA: sha, PREVIEW_PREVIOUS: previous, PREVIEW_FORCE, PREVIEW_DRY_RUN } = process.env;
  const [mode, path] = process.argv.slice(2);
  if (mode === "flags") {
    if (!path || !GITHUB_OUTPUT) throw new Error("Expected flags <settings> and GITHUB_OUTPUT");
    const enabled = await previewPublishingEnabled(path);
    const { skip, dryRun } = previewRunFlags(
      enabled, process.env.PREVIEW_TRIGGER ?? "", process.env.REQUESTED_DRY_RUN === "true",
    );
    if (!enabled) {
      console.log(skip ? "Preview publishing disabled. Skipping scheduled preview." : "Preview publishing disabled. Running in dry-run mode.");
    }
    await appendFile(GITHUB_OUTPUT, `skip=${skip}\ndry_run=${dryRun}\n`);
    return;
  }
  if (!sha || !commit.test(sha)) throw new Error("A full PREVIEW_SHA is required");
  if (mode === "notes") {
    if (!path || (previous && !commit.test(previous))) throw new Error("Invalid preview notes inputs");
    process.stdout.write(previewNotes(path, sha, previous ?? ""));
    return;
  }
  if (mode !== "decide" || !path || !GITHUB_OUTPUT) throw new Error("Expected decide <packument>, or notes <checkout>");

  const cwd = process.cwd();
  const version = JSON.parse(git(cwd, ["show", `${sha}:package.json`])).version as string;
  const decision = decidePreview({
    sha, version, now: new Date(), force: PREVIEW_FORCE === "true", dryRun: PREVIEW_DRY_RUN === "true",
    packument: await Bun.file(path).json() as Packument,
    tags: previewTags(cwd),
  });
  const outputs = [`mode=${decision.mode}`, `sha=${sha}`];
  if (decision.mode === "skip") {
    console.log(decision.reason);
  } else {
    let base = decision.previous;
    if (!base) {
      base = git(cwd, ["describe", "--tags", "--match", "v[0-9]*", "--exclude", "*-*", "--abbrev=0", sha]).trim();
      base = git(cwd, ["rev-parse", `${base}^{commit}`]).trim();
    }
    if (!commit.test(base)) throw new Error("Invalid baseline for preview notes");
    outputs.push(`version=${decision.version}`, `previous=${base}`);
    console.log(`${decision.mode} material@${decision.version} from ${sha}`);
  }
  await appendFile(GITHUB_OUTPUT, outputs.join("\n") + "\n");
}

if (import.meta.main) await main();
