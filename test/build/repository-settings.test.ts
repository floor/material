import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import config from "../../.github/repository-settings.json";
import { reconcileSettings } from "../../scripts/repository-settings";

const node = Bun.which("node");
if (!node) throw new Error("The repository settings tests require Node.");
const cli = [node, "--experimental-strip-types", fileURLToPath(new URL("../../scripts/repository-settings.ts", import.meta.url))];

type ReadOverride = { endpoint: "approval" | "repository"; body: unknown };

function fixture(options: {
  errorMethod?: string;
  drift?: boolean;
  update?: boolean;
  brokenJson?: boolean;
  networkError?: boolean;
  readOverride?: ReadOverride;
} = {}) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const logs: string[] = [];
  const { approval_policy, ...mergeSettings } = config;
  const merge = { ...mergeSettings, allow_squash_merge: options.drift ?? true };
  const approvals = { approval_policy: options.drift === false ? approval_policy : "all_external_contributors" };
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (options.networkError) throw new Error("Network unreachable");
    if (options.brokenJson) return new Response("{");
    if (method === options.errorMethod) return new Response("read or update failed", { status: 503 });
    const endpoint = url.endsWith("/fork-pr-contributor-approval") ? "approval" : "repository";
    const data = endpoint === "approval" ? approvals : merge;
    if (method === "GET") {
      const override = options.readOverride;
      return Response.json(override?.endpoint === endpoint ? override.body : data);
    }
    if (options.update !== false) Object.assign(data, body);
    return method === "PUT" ? new Response(null, { status: 204 }) : Response.json(data);
  }) as typeof fetch;
  return { calls, logs, request, log: (message: string) => logs.push(message) };
}

test("refuses an unknown setting before contacting GitHub", async () => {
  const { request, calls, log } = fixture();
  for (const token of ["fixture", undefined]) {
    const unknownSetting = { ...config, delete_branch_on_merge: true };
    await expect(reconcileSettings(unknownSetting, "apply", token, request, log)).rejects.toThrow("Unknown repository setting");
  }
  expect(calls).toEqual([]);
});

test("applies only the changed, named settings and logs readback", async () => {
  const { request, calls, logs, log } = fixture();
  await reconcileSettings(config, "apply", "fixture", request, log);
  expect(calls.map(call => call.method)).toEqual(["GET", "GET", "PATCH", "PUT", "GET", "GET"]);
  expect(calls.slice(2, 4)).toEqual([
    { method: "PATCH", url: "https://api.github.com/repos/floor/material", body: { allow_squash_merge: false } },
    {
      method: "PUT",
      url: "https://api.github.com/repos/floor/material/actions/permissions/fork-pr-contributor-approval",
      body: { approval_policy: "first_time_contributors_new_to_github" },
    },
  ]);
  expect(logs[0]).toContain("Before:");
  expect(logs).toContain("allow_squash_merge: true → false");
  expect(logs.at(-2)).toContain("After:");
  expect(logs.at(-1)).toBe("Repository settings applied and verified.");
});

test("an API error fails the run without saying settings were applied", async () => {
  for (const errorMethod of ["GET", "PATCH", "PUT"]) {
    const { request, logs, log } = fixture({ errorMethod });
    await expect(reconcileSettings(config, "apply", "fixture", request, log)).rejects.toThrow(/HTTP 503/);
    expect(logs.join("\n")).not.toContain("applied");
  }
});

test("a broken API response or network error fails before any write", async () => {
  for (const [options, error] of [
    [{ brokenJson: true }, /invalid repository settings JSON/],
    [{ networkError: true }, /request failed/],
  ] as const) {
    const { request, calls, logs, log } = fixture(options);
    await expect(reconcileSettings(config, "apply", "fixture", request, log)).rejects.toThrow(error);
    expect(calls.map(call => call.method)).toEqual(["GET", "GET"]);
    expect(logs.join("\n")).not.toContain("applied");
  }
});

test("API responses must be objects with correctly typed fields before any write", async () => {
  const cases: { readOverride: ReadOverride; error: RegExp }[] = [
    { readOverride: { endpoint: "approval", body: { approval_policy: 123 } }, error: /Unexpected fork contributor approval policy/ },
    { readOverride: { endpoint: "repository", body: { ...config, allow_merge_commit: "true" } }, error: /Expected a boolean/ },
  ];
  for (const endpoint of ["approval", "repository"] as const) {
    for (const body of [null, [], 123]) {
      cases.push({ readOverride: { endpoint, body }, error: /Expected a repository settings object/ });
    }
  }
  for (const { readOverride, error } of cases) {
    const { request, calls, logs, log } = fixture({ readOverride });
    await expect(reconcileSettings(config, "apply", "fixture", request, log)).rejects.toThrow(error);
    expect(calls.map(call => call.method)).toEqual(["GET", "GET"]);
    expect(logs.join("\n")).not.toContain("applied");
  }
});

test("an update without the expected readback fails verification", async () => {
  const { request, logs, log } = fixture({ update: false });
  await expect(reconcileSettings(config, "apply", "fixture", request, log)).rejects.toThrow("differ after the update");
  expect(logs.at(-1)).toContain("After:");
  expect(logs.join("\n")).not.toContain("applied");
});

test("scheduled drift checks issue only GET requests", async () => {
  const drift = fixture();
  await expect(reconcileSettings(config, "drift", "fixture", drift.request, drift.log)).rejects.toThrow("drift detected");
  expect(drift.calls.map(call => call.method)).toEqual(["GET", "GET"]);
  const matching = fixture({ drift: false });
  await reconcileSettings(config, "drift", "fixture", matching.request, matching.log);
  expect(matching.calls.map(call => call.method)).toEqual(["GET", "GET"]);
});

test("live apply and drift fail when the token is missing or blank", async () => {
  for (const mode of ["apply", "drift"] as const) {
    for (const token of [undefined, "", "   "]) {
      const { request, calls, logs, log } = fixture();
      await expect(reconcileSettings(config, mode, token, request, log)).rejects.toThrow("SETTINGS_TOKEN is required");
      expect(calls).toEqual([]);
      expect(logs).toEqual([]);
    }
  }
});

test("push, manual and scheduled workflow runs fail without a token", () => {
  for (const event of ["push", "workflow_dispatch", "schedule"]) {
    const result = Bun.spawnSync(cli, {
      env: {
        GITHUB_ACTIONS: "true",
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_EVENT_NAME: event,
        GITHUB_REF: "refs/heads/main",
        SETTINGS_TOKEN: "",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("SETTINGS_TOKEN is required");
    expect(result.stdout.toString()).not.toContain("Dry run");
  }
});

test("an explicit local dry run prints desired settings without a token", () => {
  const cmd = [...cli, "--dry-run"];
  const local = Bun.spawnSync(cmd, { env: {}, stdout: "pipe", stderr: "pipe" });
  expect(local.exitCode).toBe(0);
  expect(local.stdout.toString()).toContain("Dry run");
  expect(local.stdout.toString()).toContain(JSON.stringify(config));
  const actions = Bun.spawnSync(cmd, { env: { GITHUB_ACTIONS: "true" }, stdout: "pipe", stderr: "pipe" });
  expect(actions.exitCode).toBe(1);
  expect(actions.stderr.toString()).toContain("--dry-run is for local use only");
});

test("the entry point rejects missing, malformed, or incorrectly typed settings files", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "material-repository-settings-"));
  const cmd = [...cli, "--dry-run"];
  try {
    const missing = Bun.spawnSync(cmd, { cwd, env: {}, stdout: "pipe", stderr: "pipe" });
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr.toString()).toContain("Could not read .github/repository-settings.json");
    await mkdir(join(cwd, ".github"));
    await writeFile(join(cwd, ".github", "repository-settings.json"), "{");
    const malformed = Bun.spawnSync(cmd, { cwd, env: {}, stdout: "pipe", stderr: "pipe" });
    expect(malformed.exitCode).toBe(1);
    expect(malformed.stderr.toString()).toContain(".github/repository-settings.json contains invalid JSON");

    for (const [invalid, error] of [
      [{ ...config, approval_policy: false }, "Unexpected fork contributor approval policy"],
      [{ ...config, allow_merge_commit: "true" }, "Expected a boolean"],
      [{ ...config, allow_squash_merge: 0 }, "Expected a boolean"],
      [{ ...config, allow_rebase_merge: null }, "Expected a boolean"],
      [{ ...config, allow_auto_merge: [] }, "Expected a boolean"],
    ] as const) {
      await writeFile(join(cwd, ".github", "repository-settings.json"), JSON.stringify(invalid));
      const wrongType = Bun.spawnSync(cmd, { cwd, env: {}, stdout: "pipe", stderr: "pipe" });
      expect(wrongType.exitCode).toBe(1);
      expect(wrongType.stderr.toString()).toContain(error);
      expect(wrongType.stdout.toString()).not.toContain("Desired settings");
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("the workflow gates the only secret to the settings environment on main", async () => {
  const yaml = await Bun.file(".github/workflows/repository-settings.yml").text();
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
  const workflow = YAML.parse(yaml) as {
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    env?: Record<string, string>;
    jobs: Record<string, {
      if: string;
      environment: string;
      env?: Record<string, string>;
      steps: { run?: string; uses?: string; env?: Record<string, string> }[];
    }>;
  };
  expect(Object.keys(workflow.on).sort()).toEqual(["push", "schedule", "workflow_dispatch"]);
  expect(workflow.on.push).toEqual({ branches: ["main"], paths: [".github/repository-settings.json"] });
  expect(workflow.permissions).toEqual({});
  expect(Object.keys(workflow.jobs)).toEqual(["reconcile"]);
  const job = workflow.jobs.reconcile!;
  expect(job.if).toBe("github.repository == 'floor/material' && github.ref == 'refs/heads/main' && " +
    "(github.event_name == 'push' || github.event_name == 'workflow_dispatch' || github.event_name == 'schedule')");
  expect(job.environment).toBe("settings");
  expect(job.steps[0]?.run).toContain("git fetch --depth=1 https://github.com/floor/material.git refs/heads/main");
  expect(yaml.match(/secrets\.[A-Z_]+/g)).toEqual(["secrets.SETTINGS_TOKEN"]);
  const last = job.steps.at(-1);
  expect(last?.run).toBe("node --experimental-strip-types scripts/repository-settings.ts");
  expect(last?.env).toEqual({ SETTINGS_TOKEN: "${{ secrets.SETTINGS_TOKEN }}" });
  for (const env of [workflow.env, job.env, ...job.steps.slice(0, -1).map(step => step.env)]) {
    expect(Object.keys(env ?? {})).not.toContain("SETTINGS_TOKEN");
    expect(Object.values(env ?? {}).join("\n")).not.toContain("secrets.SETTINGS_TOKEN");
  }
  expect(job.steps.every(step => !Object.hasOwn(step, "uses"))).toBe(true);
});

test("the entry point rejects pull requests and dispatches from other refs", () => {
  for (const [event, ref] of [
    ["pull_request", "refs/pull/42/merge"],
    ["pull_request_target", "refs/heads/main"],
    ["workflow_dispatch", "refs/heads/next"],
    ["workflow_dispatch", "refs/tags/main"],
  ]) {
    const result = Bun.spawnSync(cli, {
      env: {
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_EVENT_NAME: event,
        GITHUB_REF: ref,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("require a trusted main workflow run");
  }
});
