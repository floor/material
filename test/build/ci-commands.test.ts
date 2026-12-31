// test/build/ci-commands.test.ts
import { describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { browserShards, DISPATCH_ONLY, GROUPS, NIGHTLY_ONLY, RELEASE_ONLY } from "../../scripts/ci-checks";
import { isIgnoredCiLabelRun } from "../../scripts/main-ci-proof";
import { COVERED_ALIASES, isCheckCommand, NON_GROUP_COMMANDS } from "./ci-workload";

interface Step {
  id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>;
  with?: { name?: string; path?: string; ref?: string; "if-no-files-found"?: string };
  "continue-on-error"?: unknown; "timeout-minutes"?: unknown;
}
interface Job {
  needs?: string | string[];
  if?: string;
  "timeout-minutes"?: string | number;
  "continue-on-error"?: unknown;
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  steps: Step[];
  strategy?: { matrix?: { include?: Record<string, string>[] | string } };
}
interface Workflow {
  "run-name"?: string;
  on?: { workflow_dispatch?: { inputs?: Record<string, unknown> } };
  jobs: Record<string, Job>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; queue?: string; "cancel-in-progress"?: string };
}

// Bun parses YAML; the installed @types/bun does not declare it yet.
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as Workflow;
const nightly = "(github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.nightly == true))";
const manifest = await Bun.file("package.json").json() as { scripts: Record<string, string>; peerDependencies: Record<string, string> };
const { scripts, peerDependencies: peers } = manifest;

// Derive the browser inventory independently of the workflow and GROUPS.
// Registering a package check without scheduling it must fail too.
const browserCommands = Object.keys(scripts).filter(name =>
  isCheckCommand(name) && !NON_GROUP_COMMANDS.includes(name) && !(name in COVERED_ALIASES)
  && !(name in RELEASE_ONLY) && !(name in NIGHTLY_ONLY) && !(name in DISPATCH_ONLY));
const COMMANDS = [...NON_GROUP_COMMANDS, ...browserCommands];

// The commands of one step: `bun test`, `bun run <script>` (direct or through
// the browser runner), and the scripts of a
// `for script in …` loop. A list written out counts once per step (the static step
// loops over it twice, to run and then to report). A list that comes from the
// matrix counts once per group it appears in, so a command in two groups, or twice
// in one, is two runs.
const commandsOf = (job: Job, step: Step): string[] => {
  if (step.name === "Run browser shard" && step.run?.includes('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"')) {
    return browserShards(GROUPS).flatMap(shard => shard.groups.flatMap(group => [...group.checks]));
  }
  const written = new Set<string>();
  const perGroup: string[] = [];
  const fromMatrix = new Set<string>();
  for (const line of (step.run ?? "").split("\n").map(text => text.trim())) {
    if (line === "bun test --isolate") written.add(line);
    const single = /^(?:bun|"\$\{runner\[@\]\}") run ([\w:-]+)$/.exec(line);
    if (single) written.add(single[1]);
    const loop = /^for script in (.+); do$/.exec(line);
    if (!loop) continue;
    const key = /^\$\{\{ matrix\.(\w+) \}\}$/.exec(loop[1]);
    if (!key) for (const script of loop[1].split(/\s+/)) written.add(script);
    else if (!fromMatrix.has(key[1])) {
      fromMatrix.add(key[1]);
      // The browser job's matrix is computed from scripts/ci-checks.ts: the full matrix is every group there.
      const include = job.strategy?.matrix?.include;
      if (key[1] === "checks" && typeof include === "string") for (const group of GROUPS) perGroup.push(...group.checks);
      else for (const entry of (include as Record<string, string>[] | undefined) ?? []) perGroup.push(...entry[key[1]].split(/\s+/));
    }
  }
  return [...written, ...perGroup];
};

const ran = Object.values(workflow.jobs).flatMap(job => job.steps.flatMap(step => commandsOf(job, step)));

const firefoxArtifact = "analysis/conformance-firefox.json";

async function runFirefoxCollector(outcome: string, payload?: string, container = true) {
  const root = await mkdtemp(join(tmpdir(), "ci-firefox-"));
  try {
    const checkout = container ? join(root, "staged") : root;
    await mkdir(join(checkout, "analysis"), { recursive: true });
    if (payload !== undefined) await Bun.write(join(checkout, firefoxArtifact), payload);
    const step = workflow.jobs.browser.steps.find(step => step.name === "Collect Firefox twin artifact")!;
    const child = Bun.spawn(["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", step.run!], {
      cwd: root, env: { ...process.env, BROWSER_CHECKOUT: container ? checkout : "", FIREFOX_OUTCOME: outcome },
      stdout: "pipe", stderr: "pipe",
    });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    const collected = Bun.file(join(root, firefoxArtifact));
    return { code, output: stdout + stderr, artifact: await collected.exists() ? await collected.text() : null };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("CI (.github/workflows/ci.yml)", () => {
  test("pins all nightly checkouts and their shared build to the resolved next revision", () => {
    const { changes, browser } = workflow.jobs;
    const pin = changes.steps.find(step => step.id === "nightly_next")!;
    expect(changes.outputs?.nightly_next_revision).toBe("${{ steps.nightly_next.outputs.sha }}");
    expect(workflow.on?.workflow_dispatch?.inputs?.nightly).toMatchObject({ type: "boolean", default: false });
    expect(pin.if).toBe(nightly);
    expect(pin.run).toContain("refs/heads/next");

    const next = "${{ needs.changes.outputs.nightly_next_revision }}";
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const checkout = job.steps.find(step => step.uses?.startsWith("actions/checkout@"));
      if (!checkout) continue;
      if (name === "changes") {
        expect(job.steps.indexOf(pin)).toBeLessThan(job.steps.indexOf(checkout));
        expect(checkout.with?.ref).toBe("${{ steps.nightly_next.outputs.sha }}");
      } else {
        expect([job.needs].flat()).toContain("changes");
        expect(checkout.with?.ref).toBe(name === "browser"
          ? "${{ needs.changes.outputs.nightly_next_revision || github.sha }}"
          : next);
      }
    }
    const rootJobs = [workflow.jobs.static, workflow.jobs.tests, workflow.jobs.build];
    for (const job of rootJobs) {
      expect(job.if).toContain(`!${nightly} || needs.changes.outputs.nightly_next_revision != ''`);
    }
    const fetch = browser.steps.find(step => step.name === "Fetch verified dist")!;
    expect(fetch.if).toBeUndefined();
    expect(fetch.env?.CI_ARTIFACT_TREE).toBe("${{ needs.build.outputs.tree }}");
    const baseline = browser.steps.find(step => step.name === "Base revision for the opt-in bar prototype");
    expect(baseline?.with?.ref).toStartWith("${{ needs.changes.outputs.nightly_next_revision ||");
    const run = browser.steps.find(step => step.name === "Run browser shard");
    expect(run?.env?.PROTOTYPE_BASE_SHA).toBe(baseline?.with?.ref);
  });

  test("uses the chosen baseline for checkout and reporting", () => {
    const steps = workflow.jobs.package.steps;
    const baseline = steps.find(step => step.name === "Check out the size baseline")!;
    expect(baseline.with?.ref).toBe("${{ steps.release.outputs.sha }}");
    const report = steps.find(step => step.name === "Report and gate package growth")!;
    expect(report.env?.MTRL_SIZE_BASE).toBe(baseline.with?.path);
    expect(report.env?.MTRL_SIZE_BASE_SHA).toBe(baseline.with?.ref);
    expect(report.env?.MTRL_SIZE_TAG).toBe("${{ steps.release.outputs.tag }}");
  });

  test("reports size growth as nightly warnings for a pinned dispatch", () => {
    const report = workflow.jobs.package.steps.find(step => step.name === "Report and gate package growth")!;
    expect(report.env?.NIGHTLY_NEXT_REVISION).toBe("${{ needs.changes.outputs.nightly_next_revision }}");
    const revision = "a".repeat(40);
    for (const [pin, expected] of [[revision, `schedule ${revision}`], ["", "workflow_dispatch dispatch-sha"]]) {
      const result = Bun.spawnSync(
        ["bash", "-e", "-c", 'bun() { printf "%s %s\n" "$GITHUB_EVENT_NAME" "$GITHUB_SHA"; }\n' + report.run],
        { env: { ...process.env, NIGHTLY_NEXT_REVISION: pin, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: "dispatch-sha" },
          stdout: "pipe", stderr: "pipe" },
      );
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      expect(result.stdout.toString().trim()).toBe(expected);
    }
  });

  test("publishes the nightly verdict on the pinned SHA with a link to the run", () => {
    const check = workflow.jobs.check;
    expect(workflow.permissions?.statuses).toBeUndefined();
    for (const [name, job] of Object.entries(workflow.jobs)) {
      expect(job.permissions?.statuses).toBe(name === "check" ? "write" : name === "changes" ? "read" : undefined);
    }
    expect(check.permissions).toEqual({ statuses: "write" });
    const status = check.steps.find(step => step.name === "Publish nightly status")!;
    expect(status.if).toBe(nightly);
    expect(status.env).toEqual({
      GH_TOKEN: "${{ github.token }}",
      NIGHTLY_NEXT_REVISION: "${{ needs.changes.outputs.nightly_next_revision }}",
      CI_RESULT: "${{ needs.ci-ok.result }}",
    });
    const revision = "a".repeat(40);
    const publish = (result: string, pin = revision) => Bun.spawnSync(
      ["bash", "-c", 'gh() { printf "%s\n" "$@"; }\n' + status.run],
      { env: {
        ...process.env, NIGHTLY_NEXT_REVISION: pin, CI_RESULT: result,
        GITHUB_REPOSITORY: "test/repo", GITHUB_SERVER_URL: "https://github.example", GITHUB_RUN_ID: "42",
      }, stdout: "pipe", stderr: "pipe" },
    );
    for (const result of ["success", "failure", "cancelled", "skipped"]) {
      const published = publish(result);
      expect(published.exitCode).toBe(0);
      expect(published.stdout.toString().trim().split("\n")).toEqual([
        "api", "--method", "POST", `repos/test/repo/statuses/${revision}`,
        "-f", "context=nightly", "-f", `state=${result === "success" ? "success" : "failure"}`,
        "-f", `description=${result === "success" ? "nightly green" : "release blocked"}`,
        "-f", "target_url=https://github.example/test/repo/actions/runs/42", "--silent",
      ]);
    }
    const missing = publish("success", "");
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout.toString()).not.toContain("statuses/");
  });

  test("blocks a release PR cut from next when the nightly status is red or missing within 36h, and skips for patches cut from main", () => {
    const gate = workflow.jobs.changes.steps.find(step => step.id === "nightly_gate")!;
    expect(gate).toBeDefined();
    // Runs only when the PR descends from next (promotion or release/* based on next),
    // never for a patch release/* cut from main.
    expect(gate.if).toContain("steps.promotion.outputs.sha != '' || steps.release.outputs.sha != ''");
    expect(gate.if).not.toContain("startsWith(github.head_ref, 'release/')");
    expect(gate.run).toContain("/status?per_page=100");
    expect((workflow.jobs["speed-readings"] as unknown as { name?: string }).name).toBe("speed-readings (notice: run on the server)");
    expect([workflow.jobs["ci-ok"].needs].flat()).not.toContain("speed-readings");
    const tip = "b".repeat(40);
    const earlier = "c".repeat(40);
    const runGate = (commits: string[], statuses: Record<string, string>, nextTip = tip) => {
      const mapScript = Object.entries(statuses)
        .map(([sha, st]) => `if [[ "$2" == *"/${sha}/status"* ]]; then printf '%s\\n' '${st}'; return 0; fi`)
        .join("\n");
      const shim = [
        `git() { if [[ "$*" == *"--format=%ct"* ]]; then printf '%s\\n' "$ORIGIN_TIME"; return 0; fi; if [ "$1" = rev-parse ]; then printf '%s\\n' "$NEXT_TIP"; return 0; fi; if [ "$1" = rev-list ]; then printf '%s\\n' ${commits.map(c => `'${c}'`).join(" ")}; return 0; fi; return 0; }`,
        `gh() { ${mapScript}\n printf '\\n'; }`,
      ].join("\n");
      return Bun.spawnSync(
        ["bash", "-c", shim + "\n" + gate.run],
        { env: {
          ...process.env, RELEASE_NEXT_SHA: tip, RELEASE_ORIGIN_SHA: tip, NEXT_TIP: nextTip,
          ORIGIN_TIME: "1700000000",
          GITHUB_REPOSITORY: "test/repo", GITHUB_SERVER_URL: "https://github.example",
        }, stdout: "pipe", stderr: "pipe" },
      );
    };
    // 1. Tip has no status (later merge moved next), earlier first-parent commit is red -> blocked.
    const movedAfterRed = runGate([tip, earlier], { [earlier]: "failure" });
    expect(movedAfterRed.exitCode).toBe(1);
    expect(movedAfterRed.stdout.toString()).toContain(`release blocked: nightly red on ${earlier}`);
    // 2. Tip itself is error -> blocked.
    const tipError = runGate([tip], { [tip]: "error" });
    expect(tipError.exitCode).toBe(1);
    expect(tipError.stdout.toString()).toContain(`release blocked: nightly red on ${tip}`);
    // 3. No commit within 36h carries a nightly status -> blocked.
    const missing = runGate([tip, earlier], {});
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout.toString()).toContain("release blocked: no nightly status on next within 36h");
    // 4. Tip has no status, earlier first-parent commit is green -> passes.
    const movedAfterGreen = runGate([tip, earlier], { [earlier]: "success" });
    expect(movedAfterGreen.exitCode).toBe(0);
    expect(movedAfterGreen.stdout.toString()).toContain(`nightly status on ${earlier}: success`);
  });

  test("nightly gate anchors at next's current tip, so a red nightly after the cut blocks", () => {
    const gate = workflow.jobs.changes.steps.find(step => step.id === "nightly_gate")!;
    const cut = "c".repeat(40);
    const later = "d".repeat(40);
    // The pinned origin (cut) is green. next moved on after the cut to a
    // commit whose nightly status is red; walking from the pinned origin
    // would miss it, walking from next's current tip blocks the release.
    const shim = [
      `git() {`,
      `  if [ "$1" = fetch ]; then return 0; fi`,
      `  if [[ "$*" == *"--format=%ct"* ]]; then printf '%s\\n' "$ORIGIN_TIME"; return 0; fi`,
      `  if [ "$1" = rev-parse ]; then printf '%s\\n' "$NEXT_TIP"; return 0; fi`,
      `  if [ "$1" = rev-list ]; then`,
      `    case "$*" in`,
      `      *"$NEXT_TIP"*) printf '%s\\n' "$LATER_SHA" "$CUT_SHA" ;;`,
      `      *"$CUT_SHA"*) printf '%s\\n' "$CUT_SHA" ;;`,
      `      *) printf '%s\\n' "$LATER_SHA" "$CUT_SHA" ;;`,
      `    esac; return 0;`,
      `  fi`,
      `  return 0`,
      `}`,
      `gh() {`,
      `  if [[ "$2" == *"/${later}/status"* ]]; then printf 'failure\\n';`,
      `  elif [[ "$2" == *"/${cut}/status"* ]]; then printf 'success\\n';`,
      `  else printf '\\n'; fi`,
      `}`,
    ].join("\n");
    const result = Bun.spawnSync(
      ["bash", "-c", shim + "\n" + gate.run],
      { env: {
        ...process.env, RELEASE_NEXT_SHA: cut, RELEASE_ORIGIN_SHA: cut,
        NEXT_TIP: later, LATER_SHA: later, CUT_SHA: cut, ORIGIN_TIME: "1700000000",
        GITHUB_REPOSITORY: "test/repo", GITHUB_SERVER_URL: "https://github.example",
      }, stdout: "pipe", stderr: "pipe" },
    );
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain(`release blocked: nightly red on ${later}`);
  });

  test("nightly gate uses the origin clock and only the newest nightly above the cut", async () => {
    const gate = workflow.jobs.changes.steps.find(step => step.id === "nightly_gate")!;
    const now = Math.floor(Date.now() / 1000);
    const originTime = now - 74 * 3600;
    const baseTime = originTime - 26 * 3600;
    const aboveTime = originTime + 24 * 3600;
    const recoveryTime = originTime + 34 * 3600;
    const gitSync = (cwd: string, args: string[], extraEnv: Record<string, string> = {}): string => {
      const res = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
          ...extraEnv,
        },
        stdout: "pipe", stderr: "pipe",
      });
      if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`);
      return res.stdout.toString().trim();
    };
    const cases = [
      { name: "green base 74h after origin", base: "success", above: undefined, recovery: false, code: 0, expect: "base-success" },
      { name: "red nightly above the cut", base: "success", above: "failure", recovery: false, code: 1, expect: "blocked-above" },
      { name: "green nightly above the cut over a green base", base: "success", above: "success", recovery: false, code: 0, expect: "base-success" },
      { name: "newer green clears the red above the cut", base: "success", above: "failure", recovery: true, code: 0, expect: "base-success" },
      { name: "newer green still needs a green base", base: "failure", above: "failure", recovery: true, code: 1, expect: "blocked-base" },
    ] as const;
    for (const scenario of cases) {
      const root = await mkdtemp(join(tmpdir(), "ci-nightly-clock-"));
      try {
        const remote = join(root, "origin.git");
        gitSync(root, ["init", "--bare", "-q", remote]);
        gitSync(root, ["--git-dir", remote, "config", "uploadpack.allowAnySHA1InWant", "true"]);
        const seed = join(root, "seed");
        gitSync(root, ["init", "-q", "-b", "main", seed]);
        gitSync(seed, ["config", "user.name", "Test"]);
        gitSync(seed, ["config", "user.email", "test@example.invalid"]);
        gitSync(seed, ["config", "commit.gpgsign", "false"]);
        const commit = async (file: string, text: string, message: string, seconds: number): Promise<string> => {
          await writeFile(join(seed, file), text);
          gitSync(seed, ["add", file]);
          const date = new Date(seconds * 1000).toISOString();
          gitSync(seed, ["commit", "-q", "-m", message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
          return gitSync(seed, ["rev-parse", "HEAD"]);
        };
        const base = await commit("base.txt", "base\n", "base", baseTime);
        gitSync(seed, ["switch", "-q", "-c", "next"]);
        const origin = await commit("origin.txt", "origin\n", "origin", originTime);
        let above = "";
        if (scenario.above !== undefined) {
          above = await commit("above.txt", "above\n", "above", aboveTime);
        }
        const recovery = scenario.recovery ? await commit("recovery.txt", "recovery\n", "recovery", recoveryTime) : "";
        gitSync(seed, ["push", "-q", remote, "main", "next"]);
        const work = join(root, "work");
        gitSync(root, ["clone", "-q", "--depth=1", "--branch", "main", `file://${remote}`, work]);
        const statuses: Record<string, string> = { [base]: scenario.base };
        if (above && scenario.above) statuses[above] = scenario.above;
        if (recovery) statuses[recovery] = "success";
        const mapScript = Object.entries(statuses)
          .map(([sha, st]) => `if [[ "$2" == *"/commits/${sha}/status?per_page=100"* ]]; then printf '%s\\n' '${st}'; return 0; fi`)
          .join("\n");
        const shim = `gh() {\n${mapScript}\nprintf '\\n';\n}`;
        const result = Bun.spawnSync(["bash", "-c", shim + "\n" + gate.run], {
          cwd: work,
          env: {
            ...process.env,
            RELEASE_ORIGIN_SHA: origin,
            GITHUB_REPOSITORY: "test/repo",
            GITHUB_SERVER_URL: "https://github.example",
          },
          stdout: "pipe", stderr: "pipe",
        });
        const stdout = result.stdout.toString();
        expect(result.exitCode, `${scenario.name}: ${stdout}${result.stderr.toString()}`).toBe(scenario.code);
        if (scenario.expect === "base-success") {
          expect(stdout, scenario.name).toContain(`nightly status on ${base}: success`);
          expect(stdout, scenario.name).not.toContain(`nightly status on ${above}: success`);
        } else {
          const blockedSha = scenario.expect === "blocked-base" ? base : above;
          expect(stdout, scenario.name).toContain(`release blocked: nightly red on ${blockedSha}`);
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  }, 30_000);

  test("identifies the pinned next origin by release kind, not next's mutable tip", async () => {
    const gitSync = (cwd: string, args: string[]): string => {
      const res = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
        },
        stdout: "pipe", stderr: "pipe",
      });
      if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`);
      return res.stdout.toString().trim();
    };
    const root = await mkdtemp(join(tmpdir(), "ci-origin-"));
    try {
      const remote = join(root, "origin.git");
      gitSync(root, ["init", "--bare", "-q", remote]);
      const seed = join(root, "seed");
      gitSync(root, ["init", "-q", "-b", "main", seed]);
      gitSync(seed, ["config", "user.name", "Test"]);
      gitSync(seed, ["config", "user.email", "test@example.invalid"]);
      gitSync(seed, ["config", "commit.gpgsign", "false"]);
      const commit = async (file: string, text: string, message: string): Promise<string> => {
        await writeFile(join(seed, file), text);
        gitSync(seed, ["add", file]);
        gitSync(seed, ["commit", "-q", "-m", message]);
        return gitSync(seed, ["rev-parse", "HEAD"]);
      };
      const packageJson = (version: string) => `${JSON.stringify({ name: "material", version }, null, 2)}\n`;
      const mainBase = await commit("package.json", packageJson("3.20.0"), "base 3.20.0");
      gitSync(seed, ["tag", "v3.20.0", mainBase]);
      gitSync(seed, ["switch", "-q", "-c", "next"]);
      const nextCut = await commit("next.txt", "cut\n", "next cut");
      const nextTip = await commit("next.txt", "later\n", "next later");
      gitSync(seed, ["switch", "-q", "-c", "release/3.21.0", nextCut]);
      const releaseHead = await commit("package.json", packageJson("3.21.0"), "release 3.21.0");
      gitSync(seed, ["switch", "-q", "-c", "main-promoted", mainBase]);
      gitSync(seed, ["merge", "--no-ff", "-q", "next", "-m", "promote next"]);
      const promotedMain = gitSync(seed, ["rev-parse", "HEAD"]);
      gitSync(seed, ["switch", "-q", "-c", "release/3.20.1", promotedMain]);
      const patchHead = await commit("package.json", packageJson("3.20.1"), "release 3.20.1");
      gitSync(seed, ["push", "-q", remote, "main", "next", "release/3.21.0", "main-promoted", "release/3.20.1", "--tags"]);

      let counter = 0;
      const cloneWork = (): string => {
        const work = join(root, `work-${++counter}`);
        gitSync(root, ["clone", "-q", "--depth=1", "--branch", "main", remote, work]);
        return work;
      };
      const runStep = async (id: string, cwd: string, env: Record<string, string>) => {
        const step = workflow.jobs.changes.steps.find((candidate) => candidate.id === id)!;
        const outFile = join(cwd, "github-output.txt");
        await writeFile(outFile, "");
        const res = Bun.spawnSync(["bash", "-c", step.run!], {
          cwd,
          env: { ...process.env, GITHUB_OUTPUT: outFile, GITHUB_REPOSITORY: "floor/material", ...env },
          stdout: "pipe", stderr: "pipe",
        });
        return { code: res.exitCode, output: await readFile(outFile, "utf8"), stderr: res.stderr.toString() };
      };

      // A minor release branch cut from next, after next moved on: the origin
      // is the next commit in the PR's history, not the current next tip.
      const release = await runStep("release", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "release/3.21.0", PR_HEAD_SHA: releaseHead,
      });
      expect(release.code, release.stderr).toBe(0);
      expect(release.output).toContain(`sha=${nextCut}`);

      // A promotion uses its pinned PR head even when next has moved and the
      // merge tree no longer equals the fetched tip.
      const promotion = await runStep("promotion", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "next", PR_HEAD_SHA: nextCut,
      });
      expect(promotion.code, promotion.stderr).toBe(0);
      expect(promotion.output).toContain(`sha=${nextCut}`);

      // A patch branch cut from main after a promotion has next as an
      // ancestor; it is still a patch from main and is not gated.
      const patch = await runStep("release", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "release/3.20.1", PR_HEAD_SHA: patchHead,
      });
      expect(patch.code, patch.stderr).toBe(0);
      expect(patch.output).not.toContain("sha=");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("gates release pull requests by their SemVer bump over the last tag, not by branch name", async () => {
    const gitSync = (cwd: string, args: string[]): string => {
      const res = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
        },
        stdout: "pipe", stderr: "pipe",
      });
      if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`);
      return res.stdout.toString().trim();
    };
    const root = await mkdtemp(join(tmpdir(), "ci-semver-"));
    try {
      const remote = join(root, "origin.git");
      gitSync(root, ["init", "--bare", "-q", remote]);
      const seed = join(root, "seed");
      gitSync(root, ["init", "-q", "-b", "main", seed]);
      gitSync(seed, ["config", "user.name", "Test"]);
      gitSync(seed, ["config", "user.email", "test@example.invalid"]);
      gitSync(seed, ["config", "commit.gpgsign", "false"]);
      const packageJson = (version: string) => `${JSON.stringify({ name: "material", version }, null, 2)}\n`;
      const commit = async (file: string, text: string, message: string): Promise<string> => {
        await writeFile(join(seed, file), text);
        gitSync(seed, ["add", file]);
        gitSync(seed, ["commit", "-q", "-m", message]);
        return gitSync(seed, ["rev-parse", "HEAD"]);
      };
      const mainBase = await commit("package.json", packageJson("3.20.3"), "base 3.20.3");
      gitSync(seed, ["tag", "v3.20.3", mainBase]);
      gitSync(seed, ["switch", "-q", "-c", "next"]);
      const nextCut = await commit("next.txt", "cut\n", "next cut");
      await commit("next.txt", "later\n", "next later");

      // Minor SemVer bump (3.20.3 -> 3.21.0) on a branch name that does not
      // end in .0: version decides, so it is cut from next and gated.
      gitSync(seed, ["switch", "-q", "-c", "release/3.21.1", nextCut]);
      const minorManifest = JSON.stringify({ name: "material", metadata: { version: "3.20.3" }, version: "3.21.0" }, null, 2);
      const minorHead = await commit("package.json", minorManifest + "\n", "release 3.21.0 with a nested metadata version");

      // Patch SemVer bump (3.20.3 -> 3.20.4) on a branch named .0: version
      // decides, so it is not a minor release cut from next and is not gated.
      gitSync(seed, ["switch", "-q", "-c", "release/3.21.0", mainBase]);
      const patchHead = await commit("package.json", packageJson("3.20.4"), "patch 3.20.4");

      gitSync(seed, ["push", "-q", remote, "main", "next", "release/3.21.1", "release/3.21.0", "--tags"]);

      let counter = 0;
      const cloneWork = (): string => {
        const work = join(root, `work-${++counter}`);
        gitSync(root, ["clone", "-q", "--depth=1", "--branch", "main", remote, work]);
        return work;
      };
      const runStep = async (id: string, cwd: string, env: Record<string, string>) => {
        const step = workflow.jobs.changes.steps.find((candidate) => candidate.id === id)!;
        const outFile = join(cwd, "github-output.txt");
        await writeFile(outFile, "");
        const res = Bun.spawnSync(["bash", "-c", step.run!], {
          cwd,
          env: { ...process.env, GITHUB_OUTPUT: outFile, GITHUB_REPOSITORY: "floor/material", ...env },
          stdout: "pipe", stderr: "pipe",
        });
        return { code: res.exitCode, output: await readFile(outFile, "utf8"), stderr: res.stderr.toString() };
      };

      const minor = await runStep("release", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "release/3.21.1", PR_HEAD_SHA: minorHead,
      });
      expect(minor.code, minor.stderr).toBe(0);
      expect(minor.output).toContain(`sha=${nextCut}`);

      const patch = await runStep("release", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "release/3.21.0", PR_HEAD_SHA: patchHead,
      });
      expect(patch.code, patch.stderr).toBe(0);
      expect(patch.output).not.toContain("sha=");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("fails closed when a gated release's next origin cannot be determined", async () => {
    const gitSync = (cwd: string, args: string[]): string => {
      const res = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
        },
        stdout: "pipe", stderr: "pipe",
      });
      if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`);
      return res.stdout.toString().trim();
    };
    const root = await mkdtemp(join(tmpdir(), "ci-origin-"));
    try {
      const remote = join(root, "origin.git");
      gitSync(root, ["init", "--bare", "-q", remote]);
      const seed = join(root, "seed");
      gitSync(root, ["init", "-q", "-b", "main", seed]);
      gitSync(seed, ["config", "user.name", "Test"]);
      gitSync(seed, ["config", "user.email", "test@example.invalid"]);
      gitSync(seed, ["config", "commit.gpgsign", "false"]);
      const commit = async (file: string, text: string): Promise<string> => {
        await writeFile(join(seed, file), text);
        gitSync(seed, ["add", file]);
        gitSync(seed, ["commit", "-q", "-m", file]);
        return gitSync(seed, ["rev-parse", "HEAD"]);
      };
      await commit("base.txt", "base\n");
      gitSync(seed, ["switch", "-q", "-c", "next"]);
      const nextTip = await commit("next.txt", "next\n");
      gitSync(seed, ["switch", "-q", "-c", "release/3.21.0", nextTip]);
      const releaseHead = await commit("release.txt", "release\n");
      gitSync(seed, ["push", "-q", remote, "main", "next", "release/3.21.0"]);

      let counter = 0;
      const cloneWork = (): string => {
        const work = join(root, `work-${++counter}`);
        gitSync(root, ["clone", "-q", "--depth=1", "--branch", "main", remote, work]);
        return work;
      };
      const runStep = async (id: string, cwd: string, env: Record<string, string>) => {
        const step = workflow.jobs.changes.steps.find((candidate) => candidate.id === id)!;
        const outFile = join(cwd, "github-output.txt");
        await writeFile(outFile, "");
        const res = Bun.spawnSync(["bash", "-c", step.run!], {
          cwd,
          env: { ...process.env, GITHUB_OUTPUT: outFile, GITHUB_REPOSITORY: "floor/material", ...env },
          stdout: "pipe", stderr: "pipe",
        });
        return { code: res.exitCode, output: await readFile(outFile, "utf8"), stderr: res.stderr.toString() };
      };

      const promotion = await runStep("promotion", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "next", PR_HEAD_SHA: "",
      });
      expect(promotion.code, "a promotion without a pinned head fails").not.toBe(0);
      expect(promotion.output).not.toContain("sha=");

      // A minor release branch whose next history cannot be read fails closed.
      gitSync(root, ["--git-dir", remote, "update-ref", "-d", "refs/heads/next"]);
      const release = await runStep("release", cloneWork(), {
        BASE_REF: "main", HEAD_REF: "release/3.21.0", PR_HEAD_SHA: releaseHead,
      });
      expect(release.code, "a release branch with no readable next fails").not.toBe(0);
      expect(release.output).not.toContain("sha=");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("fails the browser job when the nightly Firefox run is missing", async () => {
    expect(await runFirefoxCollector("skipped")).toEqual({
      code: 1, output: expect.stringContaining("Firefox twin did not run"), artifact: null,
    });
  });

  test("requires the Firefox file even after the measurement command succeeds", async () => {
    expect(await runFirefoxCollector("success")).toEqual({
      code: 1, output: expect.stringContaining("Firefox twin did not write"), artifact: null,
    });
  });

  test("keeps the Firefox evidence from the runner, including a failed comparison", async () => {
    const payload = '{"method":{"browsers":["firefox"]}}\n';
    expect(await runFirefoxCollector("success", payload, false)).toMatchObject({ code: 0, artifact: payload });
    expect(await runFirefoxCollector("failure", payload)).toMatchObject({ code: 0, artifact: payload });
  });

  test("requires the nightly Firefox artifact and leaves time to collect it", () => {
    const browser = workflow.jobs.browser;
    const check = browser.steps.find(step => step.name === "Conformance Firefox twin (nightly)")!;
    const collect = browser.steps.find(step => step.name === "Collect Firefox twin artifact")!;
    const upload = browser.steps.find(step => step.name === "Firefox twin artifact")!;
    const determinism = browser.steps.find(step => step.name === "Conformance matrix determinism (nightly)")!;
    const timeout = String(browser["timeout-minutes"]);
    expect(timeout).toStartWith(`\${{ matrix.group == 'conformance-matrix' && ${nightly} && `);
    const cap = / && (\d+) \|\| 25 \}\}$/.exec(timeout);
    expect(Number(cap?.[1])).toBeGreaterThanOrEqual(Number(check["timeout-minutes"]) + Number(determinism["timeout-minutes"]) + 20);
    expect(check.id).toBe("firefox_twin");
    expect(collect.env?.FIREFOX_OUTCOME).toBe("${{ steps.firefox_twin.outcome }}");
    expect(collect.if).toBe(check.if);
    expect(upload.if).toBe(check.if);
    expect(upload.with?.path).toBe(firefoxArtifact);
    expect(upload.with?.["if-no-files-found"]).toBe("error");
    expect(browser.steps.indexOf(upload)).toBeGreaterThan(browser.steps.indexOf(collect));
    expect(browser.steps.every(step => step.with?.["if-no-files-found"] !== "ignore")).toBe(true);
  });

  test("schedules each browser package check in exactly one group", () => {
    expect(GROUPS.flatMap(group => group.checks).sort()).toEqual([...browserCommands].sort());
  });

  test("runs the drawer press frames in Chromium and WebKit", () => {
    const group = GROUPS.find(group => group.checks.includes("drawer-pressed-layer:check"));
    expect(group?.browsers.split(" ")).toEqual(expect.arrayContaining(["chromium", "webkit"]));
  });

  test("keeps the browser checks from before automatic discovery", async () => {
    // Frozen at the migration. Never append new checks here. This catches a
    // simultaneous deletion from package.json and GROUPS during the switch.
    const original = await Bun.file("test/fixtures/ci-browser-baseline.txt").text();
    const current = new Set([...browserCommands, ...Object.keys(COVERED_ALIASES).filter(name => name in scripts)]);
    expect(original.trim().split(/\s+/).filter(name => !current.has(name))).toEqual([]);
  });

  test("runs each required command once across the workload", () => {
    expect([...ran].sort()).toEqual([...COMMANDS].sort());
  });

  // A floor run is the check's own script on another version of the peer, by a
  // script that restores the installed one: nothing a floor run could weaken.
  test("runs each peer-floor check through check-at-peer-floor.ts, on a check CI also runs as installed", () => {
    const floors = COMMANDS.filter(command => command.endsWith(":floor"));
    expect(floors.length).toBeGreaterThan(0);
    for (const floor of floors) {
      const match = /^bun run scripts\/check-at-peer-floor\.ts (\S+)(?: \S+)* -- ([\w:-]+)$/.exec(scripts[floor] ?? "");
      expect(match, `${floor} must run scripts/check-at-peer-floor.ts`).not.toBeNull();
      expect(match![2]).toBe(floor.replace(/:floor$/, ":check"));
      expect(COMMANDS).toContain(match![2]);
      expect(Object.keys(peers)).toContain(match![1]);
    }
  });

  test("runs only scripts that package.json defines", () => {
    expect(ran.filter(command => command !== "bun test --isolate" && !(command in scripts))).toEqual([]);
  });

  test("runs the keyboard-focus browser check in components-a and SMOKE", () => {
    const keyboardFocus = "bunx --bun playwright test browser-checks/keyboard-focus.pw.ts";
    expect(scripts["keyboard-focus:check"]).toBe(keyboardFocus);
    expect(GROUPS.find((group) => group.group === "components-a")?.checks).toContain("keyboard-focus:check");
    expect(COMMANDS).toContain("keyboard-focus:check");
  });

  test("runs the search IME browser check in Chromium, Firefox, and WebKit", () => {
    expect(scripts["search-ime:check"]).toBe("bunx --bun playwright test browser-checks/search-ime-composition.pw.ts");
    const groups = GROUPS.filter(group => group.checks.includes("search-ime:check"));
    expect(groups).toHaveLength(1);
    expect(groups[0]!.browsers.split(" ")).toEqual(expect.arrayContaining(["chromium", "firefox", "webkit"]));
  });

  // Browser groups and comparators can skip on a docs-only or tooling-only diff.
  // The changes job gates entry into CI and can prove that main is covered.
  const fullCi = `\${{ !cancelled() && needs.changes.result != 'skipped' && (!${nightly} || needs.changes.outputs.nightly_next_revision != '') && (needs.changes.result != 'success' || needs.changes.outputs.covered != 'true') }}`;
  const nonDocsRelease = fullCi.replace(" }}", " && needs.changes.outputs.release_type != 'docs' }}");
  test("uses only the declared job filters and fails on check errors", () => {
    const browser = workflow.jobs.browser;
    const nightlySteps = ["conformance-firefox:check"].map(command =>
      browser.steps.find(step => commandsOf(browser, step).includes(command)),
    );
    for (const step of nightlySteps) {
      expect(step?.if).toBe(`always() && matrix.group == 'conformance-matrix' && ${nightly}`);
      expect(step?.["timeout-minutes"]).toBe(24);
      expect(step?.["continue-on-error"]).toBeUndefined();
    }
    const nightlyRtl = browser.steps.find(step => commandsOf(browser, step).includes("conformance-rtl:check"));
    expect(nightlyRtl?.if).toBe(`matrix.group == 'conformance-matrix' && ${nightly}`);
    expect(nightlyRtl?.["timeout-minutes"]).toBe(24);
    expect(nightlyRtl?.["continue-on-error"]).toBeUndefined();
    // The path filter, which the full-ci label overrides: a labelled pull request runs every job.
    const affected = "(needs.changes.outputs.forced == 'true' || needs.changes.outputs.library == 'true' || needs.changes.outputs.checks == 'true' || needs.changes.outputs.run_all == 'true')";
    const ready = "needs.build.result == 'success' && needs.changes.result == 'success'";
    // The browser job runs when the selection is not empty; the comparators with the full matrix only.
    const filters: Record<string, string> = {
      tests: nonDocsRelease,
      build: nonDocsRelease,
      browser: `${ready} && needs.changes.outputs.browser == 'true' && ${affected}`,
      comparators: `${ready} && needs.changes.outputs.full == 'true' && ${affected}`,
      // Reads the changes job's outputs, and still runs when that job failed and the build did not.
      package: "${{ !cancelled() && needs.build.result == 'success' }}",
      "ssr-worker": "${{ !cancelled() && needs.build.result == 'success' }}",
    };
    const stepFilters: Record<string, string> = {
      "static:release-sync:check": nightly,
      "package:combined-stylesheet-pins:check": "steps.release.outputs.candidate == 'true'",
      "package:matrix:provenance": "steps.release.outputs.candidate == 'true'",
      "browser:Run browser shard": `matrix.group != 'conformance-matrix' || !${nightly}`,
      "browser:matrix:determinism": `matrix.group == 'conformance-matrix' && ${nightly}`,
    };
    const loose: string[] = [];
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps.filter(step => !nightlySteps.includes(step) && step !== nightlyRtl && commandsOf(job, step).length);
      if (!steps.length) continue;
      const filtered = name in filters && job.if === filters[name] ||
        ["static", "tests", "build"].includes(name) && job.if === fullCi;
      if (job.if !== undefined && !filtered) loose.push(`${name}: if`);
      if (job["continue-on-error"] !== undefined) loose.push(`${name}: continue-on-error`);
      for (const step of steps) {
        const command = commandsOf(job, step).join(" ");
        const expected = stepFilters[`${name}:${step.name}`] ?? stepFilters[`${name}:${command}`];
        if (step.if !== expected) loose.push(`${name} (${step.name ?? command}): if`);
        if (step["continue-on-error"] !== undefined) loose.push(`${name} (${command}): continue-on-error`);
      }
    }
    expect(loose).toEqual([]);
  });

  // A command that hangs runs until the run is cancelled. On 2026-11-03 the
  // adapters job's checks step held its job for 30 minutes, and the step's log
  // was gone afterwards, so nothing named the sub-check that hung. A step that
  // loops over a group of commands therefore carries a deadline that fails on
  // its own, and logs each sub-check's start and its end.
  test("bounds a hung group of checks, and names each sub-check it runs", () => {
    const unbounded: string[] = [];
    for (const [jobName, job] of Object.entries(workflow.jobs)) {
      for (const step of job.steps) {
        const run = step.run ?? "";
        if (!run.includes("for script in ${{ matrix.")) continue;
        const label = `${jobName}: ${step.name ?? "unnamed step"}`;
        const minutes = step["timeout-minutes"];
        if (typeof minutes !== "number" || minutes < 1 || minutes > 10) unbounded.push(`${label}: timeout-minutes is ${String(minutes)}`);
        if (!run.includes('echo "::group::$script (start)"')) unbounded.push(`${label}: no start line`);
        if (!run.includes('echo "$script: passed in $((SECONDS - start))s"')) unbounded.push(`${label}: no end line`);
      }
    }
    expect(unbounded).toEqual([]);
  });

  test("gates ci-ok on every other job, and a skipped job still passes", () => {
    const gate = workflow.jobs["ci-ok"];
    const check = workflow.jobs.check;
    const jobs = Object.keys(workflow.jobs).filter(name => name !== "ci-ok" && name !== "check" && name !== "nightly-issue" && name !== "speed-readings").sort();
    expect([gate.needs].flat().sort()).toEqual(jobs);
    expect(gate.if).toStartWith("always() &&");
    const body = gate.steps.map(step => step.run ?? "").join("\n");
    expect(body).toContain("success|skipped");
    for (const job of jobs) expect(body).toContain(`needs.${job}.result`);
    expect([check.needs].flat()).toEqual(["ci-ok", "changes"]);
    expect(check.if).toBe(gate.if);
    const mirror = check.steps.map(step => step.run ?? "").join("\n");
    expect(mirror).toContain("[ '${{ needs.ci-ok.result }}' = success ]");
  });

  test("opens, updates idempotently, and closes a single 'nightly red' issue on nightly runs", async () => {
    const job = workflow.jobs["nightly-issue"];
    expect(job).toBeDefined();
    expect(job.if).toBe(`always() && ${nightly} && github.repository == 'floor/material'`);
    expect([job.needs].flat()).toEqual(["ci-ok", "changes"]);
    expect(job.permissions).toEqual({ actions: "read", issues: "write" });
    expect(job.steps.every(step => !step.uses)).toBe(true);
    const step = job.steps[0]!;
    expect(step.env?.GH_REPO).toBe("${{ github.repository }}");
    const script = step.run!;

    const dir = await mkdtemp(join(tmpdir(), "nightly-issue-"));
    const logFile = join(dir, "gh.log");
    try {
      await writeFile(join(dir, "gh"), `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = api ]; then
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --paginate) shift ;;
      *) url="$1"; shift ;;
    esac
  done
  case "$url" in
    *"/issues?"*) printf '%s\\n' "$MOCK_ISSUES" ;;
    *"/jobs?"*) printf '%s\\n' "$MOCK_JOBS" ;;
    *) exit 99 ;;
  esac
  exit 0
fi
if [ -z "\${GH_REPO:-}" ]; then
  echo "failed to run git: fatal: not a git repository (or any of the parent directories): .git" >&2
  exit 1
fi
printf '%s %s\\n' "$GH_REPO" "$*" >> "${logFile}"
`);
      await chmod(join(dir, "gh"), 0o755);

      const sha = "0123456789abcdef0123456789abcdef01234567";
      const runUrl = "https://github.com/floor/material/actions/runs/999";
      const ghRepo = step.env?.GH_REPO?.replace("${{ github.repository }}", "floor/material") ?? "";
      const runStep = async (ciResult: string, issues: unknown[], jobs: unknown[]) => {
        await writeFile(logFile, "");
        const res = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
          cwd: dir,
          env: {
            ...process.env,
            PATH: `${dir}:${process.env.PATH}`,
            GH_REPO: ghRepo,
            GITHUB_REPOSITORY: "floor/material",
            GITHUB_RUN_ID: "999",
            CI_RESULT: ciResult,
            NIGHTLY_NEXT_REVISION: sha,
            RUN_URL: runUrl,
            MOCK_ISSUES: JSON.stringify(issues),
            MOCK_JOBS: JSON.stringify({ jobs }),
          },
          stdout: "pipe",
          stderr: "pipe",
        });
        return { res, log: (await readFile(logFile, "utf8")).trim() };
      };

      // 1. Red run with no open issue -> creates one 'nightly red' issue with failing jobs, run URL, and SHA.
      const opened = await runStep(
        "failure",
        [{ number: 12, title: "other", pull_request: null }],
        [
          { name: "package", conclusion: "failure" },
          { name: "browser (host-02)", conclusion: "timed_out" },
          { name: "static", conclusion: "success" },
          { name: "ci-ok", conclusion: "failure" },
        ],
      );
      expect(opened.res.exitCode).toBe(0);
      expect(opened.log).toContain("floor/material issue create --title nightly red --body");
      expect(opened.log).toContain(runUrl);
      expect(opened.log).toContain(sha);
      expect(opened.log).toContain("`package` (failure)");
      expect(opened.log).toContain("`browser (host-02)` (timed_out)");
      expect(opened.log).not.toContain("`static`");

      // 2. Second red run with existing open issue #42 -> edits #42 idempotently (no duplicate create).
      const updated = await runStep(
        "failure",
        [{ number: 42, title: "nightly red", pull_request: null }],
        [{ name: "tests", conclusion: "failure" }],
      );
      expect(updated.res.exitCode).toBe(0);
      expect(updated.log).toContain("floor/material issue edit 42 --body");
      expect(updated.log).not.toContain("issue create");
      expect(updated.log).toContain("`tests` (failure)");

      // 3. Next green run with open issue #42 -> comments with run URL + SHA and closes #42.
      const closed = await runStep(
        "success",
        [{ number: 42, title: "nightly red", pull_request: null }],
        [],
      );
      expect(closed.res.exitCode).toBe(0);
      expect(closed.log).toContain("floor/material issue comment 42 --body");
      expect(closed.log).toContain(runUrl);
      expect(closed.log).toContain(sha);
      expect(closed.log).toContain("floor/material issue close 42");

      // 4. Green run with no open issue -> no-op.
      const noop = await runStep("success", [], []);
      expect(noop.res.exitCode).toBe(0);
      expect(noop.log).toBe("");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("classifies a pull request before skipping browser jobs and comparators", () => {
    const changes = workflow.jobs.changes;
    expect(changes.outputs?.library).toBe("${{ steps.release_scope.outputs.library || steps.classify.outputs.library }}");
    expect(changes.outputs?.checks).toBe("${{ steps.release_scope.outputs.checks || steps.classify.outputs.checks }}");
    expect(changes.outputs?.docs_only).toBe("${{ steps.release_scope.outputs.docs_only || steps.classify.outputs.docs_only }}");
    expect(changes.outputs?.run_all).toBe("${{ steps.release_scope.outputs.run_all || steps.classify.outputs.run_all }}");
    const script = changes.steps.map(step => step.run ?? "").join("\n");
    expect(script).toContain("README.md) ;;");
    expect(script).toContain("README.md|test/*");
    expect(script).toContain('git diff -M --name-status "$BASE_SHA...HEAD"');
    expect(script).toContain("if ! git fetch --quiet --depth=1 origin");
    expect(script).toContain("jq -r '.version // empty'");
    expect(script).not.toContain("PR_TITLE");
    expect(script).not.toContain("release:");
    expect(workflow.jobs.browser.needs).toEqual(["build", "changes"]);
    expect(workflow.jobs.comparators.needs).toEqual(["build", "changes"]);
  });

  test("reuses CI results on main only after a successful tree proof", () => {
    const { changes, static: staticJob, tests, build, package: pack } = workflow.jobs;
    expect(changes.outputs?.covered).toBe("${{ (steps.proof.outcome == 'success' && steps.proof.outputs.covered == 'true') || steps.same_ci.outputs.result != '' }}");
    const proof = changes.steps.find(step => step.run === "bun scripts/main-ci-proof.ts check");
    expect(proof?.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(proof?.["continue-on-error"]).toBe(true);
    expect(staticJob.needs).toBe("changes");
    expect(staticJob.if).toBe(fullCi);
    for (const root of [tests, build]) {
      expect(root.needs).toBe("changes");
      expect(root.if).toBe(nonDocsRelease);
    }
    const size = pack.steps.findIndex(step => step.name === "Report and gate package growth");
    const record = pack.steps.findIndex(step => step.run === "bun scripts/main-ci-proof.ts record");
    expect(size).toBeGreaterThanOrEqual(0);
    expect(record).toBeGreaterThan(size);
    // A release-based size measurement is required for stable publish proof.
    const sameRepoPr = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && steps.release.outputs.candidate == 'true' && (needs.changes.outputs.full == 'true' || needs.changes.outputs.release_type == 'patch')";
    expect(pack.needs).toEqual(["build", "changes"]);
    expect(pack.steps[record].if).toBe(sameRepoPr);
    const upload = pack.steps.findIndex(step => step.with?.name === "pr-merge-proof");
    expect(upload).toBeGreaterThan(record);
    expect(pack.steps[upload].if).toBe(sameRepoPr);
    const gate = workflow.jobs["ci-ok"].steps.map(step => step.run ?? "").join("\n");
    expect(gate).toContain("needs.changes.result }}:${{ needs.changes.outputs.covered }}' != success:true");
    expect(gate).toContain("needs.package.result }}' != success:success:success:success");
  });

  test("passes the original browser groups to the sequential shard runner", () => {
    const browser = workflow.jobs.browser;
    const step = browser.steps.find(step => step.name === "Run browser shard");
    expect(step?.run).toContain('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"');
    expect(browser.strategy).toMatchObject({ "fail-fast": false });
  });

  test("computes the browser matrix in the changes job, and fails the run when it cannot", () => {
    const changes = workflow.jobs.changes;
    expect(changes.outputs?.full).toBe("${{ steps.select.outputs.full }}");
    expect(changes.outputs?.browser_matrix).toBe("${{ steps.select.outputs.browser_matrix }}");
    expect(changes.outputs?.browser).toBe("${{ steps.select.outputs.browser }}");
    expect(changes.outputs?.forced).toBe("${{ steps.select.outputs.forced }}");
    const select = changes.steps.find(step => step.run === "bun scripts/ci-checks.ts select") as (Step & { id?: string; env?: Record<string, string> }) | undefined;
    expect(select?.id).toBe("select");
    expect(select?.if).toBeUndefined();
    expect(select?.["continue-on-error"]).toBeUndefined();
    const fullCiLabel = "${{ (github.event.label.name == 'full-ci' || contains(github.event.pull_request.labels.*.name, 'full-ci')) && 'full-ci' || '' }}";
    expect(select?.env?.CI_LABELS).toBe(fullCiLabel);
    expect(changes.steps.find(step => step.id === "release_scope")?.env?.CI_LABELS).toBe(fullCiLabel);
    expect(select?.env?.CI_RUN_ALL).toBe("${{ steps.release_scope.outputs.run_all || steps.classify.outputs.run_all }}");
    expect(select?.env?.CI_RELEASE_TYPE).toBe("${{ steps.release_scope.outputs.release_type }}");
    expect(select?.env?.CI_PACKAGE_JSON_VERSION_ONLY).toBe("${{ steps.release_scope.outputs.package_json_version_only }}");
    // The fast tier is a repository variable: unset, the selection is every check.
    expect(select?.env?.CI_FAST_TIER).toBe("${{ vars.CI_FAST_TIER }}");
    // And only for a pull request into the branch the merge queue protects.
    expect(select?.env?.CI_BASE_REF).toBe("${{ github.base_ref }}");
    const classify = changes.steps.map(step => step.run ?? "").join("\n");
    expect(classify).toContain('> "$RUNNER_TEMP/changed-files.txt"');
    expect(String(workflow.jobs.browser.strategy?.matrix?.include)).toBe("${{ fromJSON(needs.changes.outputs.browser_matrix) }}");
    // The step that runs the checks reads its list and its arguments from the matrix.
    const checks = workflow.jobs.browser.steps.map(step => step.run ?? "").join("\n");
    expect(checks).toContain('scripts/ci-browser-shard.ts "$BROWSER_GROUPS"');
    const shardStep = workflow.jobs.browser.steps.find(step => step.name === "Run browser shard") as Step & { env: Record<string, string> };
    expect(shardStep.env.BROWSER_GROUPS).toBe("${{ matrix.groups }}");
  });

  test("runs on the merge queue, with every job and the same required check", () => {
    const raw = workflow as unknown as { on: Record<string, unknown> };
    expect(Object.keys(raw.on).sort()).toEqual(["merge_group", "pull_request", "push", "schedule", "workflow_dispatch"]);
    // No job is limited to an event that leaves the merge queue out of the gate.
    for (const name of ["ci-ok", "check"]) expect(workflow.jobs[name].if).toContain("always() && (github.event.action != 'labeled' || github.event.label.name == 'full-ci') && !(github.event.action == 'edited'");
    const classify = workflow.jobs.changes.steps.map(step => step.run ?? "").join("\n");
    expect(classify).toContain('if [ "$EVENT_NAME" != "pull_request" ]; then');
    // A merge queue run compares sizes and prototypes with the commit it is queued on.
    const text = JSON.stringify(workflow);
    expect(text.split("github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha").length - 1).toBe(2);
    const sizeBaseline = workflow.jobs.package.steps.find(step => step.name === "Choose the size baseline")!;
    expect(sizeBaseline.env?.PR_BASE_SHA).toBe("${{ github.event.pull_request.base.sha }}");
    expect(sizeBaseline.env?.BASE_SHA).toContain("github.event.merge_group.base_sha");
    expect(text).toContain("github.event.merge_group.head_ref");
  });

  test("fails ci-ok when a job the run was meant to run was skipped", () => {
    const gate = workflow.jobs["ci-ok"].steps.map(step => step.run ?? "").join("\n");
    expect(gate).toContain('require "${{ needs.identity.result }}" identity');
    expect(gate).toContain('require "${{ needs.ssr-worker.result }}" ssr-worker');
    expect(gate).toContain("if [ '${{ needs.changes.outputs.browser }}' = true ]; then require \"${{ needs.browser.result }}\" browser; fi");
    expect(gate).toContain("if [ '${{ needs.changes.outputs.full }}' = true ]; then require \"${{ needs.comparators.result }}\" comparators; fi");
    expect(gate).toContain('[ "$1" = success ] || { echo "::error::$2 was meant to run and is $1"; exit 1; }');
    // The requirement sits in the branch a covered push to main does not take.
    const open = gate.indexOf("!= success:true ]; then");
    expect(open).toBeGreaterThan(0);
    expect(gate.indexOf("require() {")).toBeGreaterThan(open);
    // What "meant to run" reads for the browser and the comparators is the changes job's own path filter.
    // The full-ci label counts as affected: a labelled documents-only pull request must run them too.
    expect(gate).toContain("affected='${{ needs.changes.outputs.forced == 'true' || needs.changes.outputs.library == 'true' || needs.changes.outputs.checks == 'true' || needs.changes.outputs.run_all == 'true' }}'");
  });

  test("treats a release on the merge queue as it does on its pull request", () => {
    const pack = workflow.jobs.package;
    const release = pack.steps.find(step => step.name === "Choose the size baseline") as (Step & { env?: Record<string, string> }) | undefined;
    const run = release?.run ?? "";
    expect(run).toContain('if [ "$GITHUB_EVENT_NAME" = pull_request ] || [ "$GITHUB_EVENT_NAME" = merge_group ]; then');
    expect(run).toContain('if [[ "$title" == release:* || "$base_version" != "$head_version" ]]; then');
    // On the queue the title is read from the queued pull request, found from the group's ref.
    expect(release?.env?.MERGE_GROUP_REF).toBe("${{ github.event.merge_group.head_ref }}");
    expect(run).toContain('gh api "repos/$GITHUB_REPOSITORY/pulls/$number" --jq \'.title // ""\'');
    const pins = pack.steps.findIndex(step => step.run === "bun run combined-stylesheet-pins:check");
    const size = pack.steps.findIndex(step => step.name === "Report and gate package growth");
    expect(pins).toBeGreaterThan(size);
    expect(pack.steps[pins].if).toBe("steps.release.outputs.candidate == 'true'");
    expect(pack.steps.find(step => step.name === "Matrix provenance on a release candidate")).toEqual({
      name: "Matrix provenance on a release candidate", if: "steps.release.outputs.candidate == 'true'", run: "bun run matrix:provenance",
    });
  });

  test("requires matrix provenance before packing the tarball to publish", async () => {
    const release = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as Workflow;
    const steps = release.jobs.verify.steps;
    const provenance = steps.findIndex(step => step.name === "Matrix provenance");
    expect(provenance).toBeGreaterThanOrEqual(0);
    expect(steps[provenance]).toEqual({ name: "Matrix provenance", run: "bun run matrix:provenance" });
    expect(steps.findIndex(step => step.name === "Pack the tarball")).toBeGreaterThan(provenance);
  });

  test("handles the label event as well as pull request changes", () => {
    const raw = workflow as unknown as { on: { pull_request: { types: string[] } } };
    expect(raw.on.pull_request.types).toEqual(["opened", "synchronize", "reopened", "edited", "labeled"]);
  });

  test("reuses only a completed full run for this PR, head and base", async () => {
    const step = workflow.jobs.changes.steps.find(candidate => candidate.id === "same_ci");
    const head = "b".repeat(40);
    const base = "c".repeat(40);
    const expression = /^\$\{\{([\s\S]+)\}\}$/.exec(workflow["run-name"] ?? "")?.[1];
    if (!expression) throw new Error("CI must define its run-name expression");
    const displayTitle = (action: string, label: string | null, labelNames: string[] = []): string => {
      const github = {
        event_name: "pull_request",
        head_ref: "fix/example",
        base_ref: "next",
        event: {
          action,
          number: 7,
          label: { name: label },
          changes: { base: { ref: { from: "" } }, body: { from: "" }, title: { from: "" } },
          pull_request: { base: { sha: base }, body: "", title: "" },
        },
        run_id: "16",
      };
      // The title uses ordinary logical operators and Actions helpers.
      // Project the label names as Actions does before evaluating the expression.
      return runInNewContext(expression.replaceAll("github.event.pull_request.labels.*.name", "labelNames"), {
        github,
        labelNames,
        startsWith: (value: string, prefix: string) => (value ?? "").startsWith(prefix),
        contains: (value: string | string[], name: string) => (value ?? "").includes(name),
        format: (template: string, ...args: unknown[]) =>
          template.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)])),
      }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } }) as string;
    };
    const display = displayTitle("synchronize", null);
    const prior = { id: 16, head_sha: head, status: "completed", conclusion: "success", display_title: display };
    const forced = { ...prior, display_title: displayTitle("labeled", "full-ci", ["full-ci"]) };
    const ignored = { ...prior, display_title: displayTitle("labeled", "documentation", ["documentation"]) };
    const fullJobs = [
      { name: "browser (shard-1)", conclusion: "success" },
      { name: "comparator (react)", conclusion: "success" },
    ];
    const mockGh = `
      gh() {
        case "$*" in
          */ci.yml/runs*) printf '%s\\n' "$PRIOR_RUNS" ;;
          */jobs*) printf '%s\\n' "$PRIOR_JOBS" ;;
          *) return 1 ;;
        esac
      }
    `;
    const dir = await mkdtemp(join(tmpdir(), "ci-reuse-"));
    const outputFile = join(dir, "outputs");
    const output = async (runs: unknown[], jobs: unknown[] = fullJobs, releaseScope = false) => {
      await writeFile(outputFile, "");
      const child = Bun.spawnSync(["bash", "-c", `${mockGh}\n${step!.run}`], {
        env: {
          ...process.env, GITHUB_REPOSITORY: "owner/library", GITHUB_RUN_ID: "17",
          PR_BASE_SHA: base, PR_HEAD_SHA: head, PR_NUMBER: "7", GITHUB_OUTPUT: outputFile,
          RELEASE_SCOPE: String(releaseScope),
          PRIOR_RUNS: JSON.stringify({ workflow_runs: runs }),
          PRIOR_JOBS: JSON.stringify({ jobs }),
        },
        stdout: "pipe", stderr: "pipe",
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      return readFile(outputFile, "utf8");
    };
    const result = async (...args: Parameters<typeof output>) =>
      (await output(...args)).split("\n").find(line => line.startsWith("result="));
    try {
      expect(step?.if).toContain("github.event.action == 'opened' && contains(github.event.pull_request.labels.*.name, 'full-ci')");
      expect(step?.if).toContain("github.event.action == 'labeled' && github.event.label.name == 'full-ci'");
      expect(isIgnoredCiLabelRun(ignored)).toBe(true);
      expect(isIgnoredCiLabelRun(prior)).toBe(false);
      expect(isIgnoredCiLabelRun(forced)).toBe(false);
      expect(forced.display_title).toBe(`${display} (full-ci)`);
      expect(displayTitle("opened", null, ["full-ci"])).toBe(forced.display_title);
      expect(await result([ignored])).toBeUndefined();
      expect(await result([forced])).toBe("result=success");
      expect(await result([{ ...forced, conclusion: "failure" }])).toBe("result=failure");
      expect(await result([prior])).toBe("result=success");
      expect(await result([prior], fullJobs, true)).toBeUndefined();
      expect(await result([forced], fullJobs, true)).toBe("result=success");
      const mirror = { name: "ci-ok", conclusion: "success", steps: [{ name: "Reuse full CI run 15", conclusion: "success" }] };
      expect(await output([forced], [mirror])).toBe("result=success\nrun=15\n");
      expect(await result([prior], fullJobs.slice(0, 1))).toBeUndefined();
      expect(await result([{ ...forced, status: "in_progress" }])).toBeUndefined();
      expect(await result([{ ...forced, conclusion: "cancelled" }])).toBeUndefined();
      expect(await result([{ ...forced, id: 17 }])).toBeUndefined();
      expect(await result([{ ...forced, head_sha: "a".repeat(40) }])).toBeUndefined();
      expect(await result([{ ...forced, display_title: display.replace("#7", "#8") + " (full-ci)" }])).toBeUndefined();
      expect(await result([{ ...forced, display_title: display.replace(base, "d".repeat(40)) + " (full-ci)" }])).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("cancels a superseded pull request run and never a run on main", () => {
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' && github.event.action == 'synchronize' }}");
    const group = workflow.concurrency?.group ?? "";
    expect(group).toContain("github.run_id");
    expect(group).toContain("github.event.pull_request.number");
    expect(group).toContain("github.event.action != 'edited' && github.event.action != 'reopened'");
    expect(group).toContain("github.event.action != 'labeled' || github.event.label.name == 'full-ci'");
    expect(group).not.toContain("github.ref");
  });
});
