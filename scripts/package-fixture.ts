import assert from "node:assert/strict";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stagePackage } from "./package-stage";

export async function run(command: string[], cwd = process.cwd(), env?: Record<string, string>) {
  const child = Bun.spawn(command, { cwd, env: env && { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  assert.equal(code, 0, `${command.join(" ")} failed:\n${stdout}\n${stderr}`);
  return stdout;
}

/** The step of publish.yml that turns the checkout into what npm packs. */
export const PUBLISH_STEP = "The published manifest and README";

// Bun parses YAML; the installed @types/bun does not declare it yet.
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

/** The commands of that step, as the workflow file has them. The step lives in `verify`,
 *  the job that packs the tarball (and holds no id-token). */
export async function publishStepCommands(): Promise<string> {
  const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
    jobs: { verify: { steps: { name?: string; run?: string }[] } };
  };
  const step = workflow.jobs.verify.steps.find(candidate => candidate.name === PUBLISH_STEP);
  assert(step?.run, `publish.yml has no step named "${PUBLISH_STEP}" with a run script`);
  return step.run;
}

/** Keep the catalogue layout and field width while removing checkout-specific provenance. */
export function catalogueForSize(document: string): string {
  const stamp = /^( +"sourceCommit": ")[0-9a-f]{40}(",)$/m;
  assert.match(document, stamp, "Missing source commit in the built token catalogue");
  return document.replace(stamp, (_line, before, after) => before + "0".repeat(40) + after);
}

/**
 * Install the npm tarball without dependencies or network access.
 *
 * The tarball is the one a release publishes, not the working tree's: the
 * packable files are staged exactly as publish.yml stages them, with the
 * shipped Sass normalized (scripts/package-stage.ts), publish.yml's own step
 * strips repository-only fields from the manifest, and npm packs the result.
 * Size measurements use a fixed source
 * commit in the staged token catalogue. The built catalogue and the
 * publishing workflow keep the actual source commit.
 */
export async function createPackageFixture({ forSize = false } = {}) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mtrl-consumer-")));
  const cleanup = () => rm(directory, { recursive: true, force: true });
  try {
    const verifiedTarball = process.env.MTRL_PACKAGE_TARBALL;
    if (verifiedTarball) {
      assert(!forSize, "Size measurements must use their normalized staging copy");
      const archive = resolve(verifiedTarball);
      const installed = join(directory, "node_modules/material");
      const entries = (await run(["tar", "-tzf", archive])).trim().split("\n");
      const files = entries.filter(path => path.startsWith("package/") && !path.endsWith("/"))
        .map(path => ({ path: path.slice("package/".length) }));
      await mkdir(installed, { recursive: true });
      await run(["tar", "-xzf", archive, "-C", installed, "--strip-components=1"]);
      await writeFile(join(directory, "package.json"), '{"type":"module"}');
      return { directory, installed, pack: { files }, cleanup };
    }
    const stage = join(directory, "stage");
    await stagePackage(stage);
    const catalogue = Bun.file(join(stage, "dist/tokens/catalogue.json"));
    if (forSize && await catalogue.exists()) {
      await Bun.write(catalogue, catalogueForSize(await catalogue.text()));
    }
    // As GitHub runs a step: bash, stopping at the first failing command.
    await run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", await publishStepCommands()], stage);
    const [pack] = JSON.parse(await run([
      "npm", "pack", "--ignore-scripts", "--json", "--pack-destination", directory,
      "--cache", join(directory, "npm-cache"),
    ], stage));
    const installed = join(directory, "node_modules/material");
    await mkdir(installed, { recursive: true });
    await run(["tar", "-xzf", join(directory, pack.filename), "-C", installed, "--strip-components=1"]);
    await writeFile(join(directory, "package.json"), '{"type":"module"}');
    return { directory, installed, pack, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
