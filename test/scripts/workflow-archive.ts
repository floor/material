// Shared helper for tests that materialize the exact trusted file set
// downloaded and unpacked by `.github/workflows/merge-evidence.yml`.
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface WorkflowDownloads {
  singleFiles: Array<{ src: string; dest: string }>;
  tarPatterns: string[];
}

export function parseMergeEvidenceWorkflow(repoRoot: string): {
  workflowText: string;
  downloads: WorkflowDownloads;
} {
  const workflowText = readFileSync(resolve(repoRoot, ".github/workflows/merge-evidence.yml"), "utf8");
  const singleFiles: Array<{ src: string; dest: string }> = [];
  const curlRe =
    /curl\s+[^\n]*?"https:\/\/raw\.githubusercontent\.com\/floor\/material\/\$GITHUB_WORKFLOW_SHA\/([^"]+)"\s+-o\s+"\$RUNNER_TEMP\/([^"]+)"/g;
  for (const match of workflowText.matchAll(curlRe)) {
    singleFiles.push({ src: match[1]!, dest: match[2]! });
  }
  const tarBlock = /tar\s+-xz\s+--strip-components=1\s+--wildcards\s+-C\s+"\$RUNNER_TEMP"([\s\S]*?)(?:\n\s*-\s+name:|\n\s*$)/m.exec(
    workflowText,
  );
  const tarPatterns = tarBlock
    ? [...tarBlock[1]!.matchAll(/'(\*\/[^']+)'/g)].map((m) => m[1]!)
    : [];
  return { workflowText, downloads: { singleFiles, tarPatterns } };
}

export function materializeMergeEvidenceWorkflow(
  repoRoot: string,
  destDir: string,
  downloads: WorkflowDownloads,
  includeTarball = true,
): void {
  for (const { src, dest } of downloads.singleFiles) {
    const out = join(destDir, dest);
    mkdirSync(dirname(out), { recursive: true });
    cpSync(resolve(repoRoot, src), out);
  }
  if (!includeTarball) return;
  const tarball = join(destDir, ".trusted-base.tar.gz");
  try {
    const archive = Bun.spawnSync(
      [
        "tar",
        "-czf",
        tarball,
        "--transform",
        "s,^,floor-material-trusted/,",
        "-C",
        repoRoot,
        "scripts/ci-checks",
        "src",
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (archive.exitCode !== 0) {
      throw new Error(`tar create failed: ${archive.stderr.toString()}`);
    }
    const extract = Bun.spawnSync(
      ["tar", "-xzf", tarball, "--strip-components=1", "--wildcards", "-C", destDir, ...downloads.tarPatterns],
      { stdout: "pipe", stderr: "pipe" },
    );
    if (extract.exitCode !== 0) {
      throw new Error(`tar extract failed: ${extract.stderr.toString()}`);
    }
  } finally {
    rmSync(tarball, { force: true });
  }
}
