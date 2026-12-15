// test/build/md3io-dispatch.test.ts
import { describe, expect, test } from "bun:test";
import {
  buildDispatchPayload,
  buildNextDispatchPayload,
  computeTarballIntegrity,
  dispatchNextToMd3io,
  dispatchToMd3io,
  type DispatchInput,
} from "../../scripts/notify-md3io";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

interface WorkflowStep {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
  run?: string;
}

interface WorkflowJob {
  if?: string;
  needs?: string | string[];
  env?: Record<string, string>;
  environment?: string | { name?: string };
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  container?: { image?: string; options?: string };
  steps: WorkflowStep[];
}

interface WorkflowDoc {
  jobs: Record<string, WorkflowJob>;
}

const COMMIT = "a".repeat(40);
const SAMPLE_BYTES = new TextEncoder().encode("synthetic-tarball-payload");
const SAMPLE_INTEGRITY = computeTarballIntegrity(SAMPLE_BYTES);

describe("notify-md3io dispatch payload and secret handling", () => {
  test("builds the exact material-published dispatch payload for stable publishes", () => {
    const stable = buildDispatchPayload({
      version: "3.18.5",
      distTag: "latest",
      integrity: SAMPLE_INTEGRITY.integrity,
      commit: COMMIT,
      runId: "123456789",
    });
    expect(stable).toEqual({
      event_type: "material-published",
      client_payload: {
        version: "3.18.5",
        distTag: "latest",
        integrity: SAMPLE_INTEGRITY.integrity,
        commit: COMMIT,
        runId: "123456789",
      },
    });
  });

  test("rejects malformed payload fields before any network call", () => {
    const valid: DispatchInput = {
      version: "3.18.5",
      distTag: "latest",
      integrity: SAMPLE_INTEGRITY.integrity,
      commit: COMMIT,
      runId: "100",
    };
    expect(() => buildDispatchPayload({ ...valid, version: "not-a-version" })).toThrow("invalid version");
    expect(() => buildDispatchPayload({ ...valid, distTag: "next" as unknown as "latest" })).toThrow("invalid distTag");
    expect(() => buildDispatchPayload({ ...valid, integrity: "md5-abc" })).toThrow("invalid SRI sha512 integrity");
    expect(() => buildDispatchPayload({ ...valid, commit: "abc123" })).toThrow("invalid 40-hex commit");
    expect(() => buildDispatchPayload({ ...valid, runId: "0" })).toThrow("invalid runId");
  });

  test("skips cleanly with one notice and zero network calls when MD3IO_DISPATCH_TOKEN is absent", async () => {
    const logs: string[] = [];
    let called = false;
    const result = await dispatchToMd3io(
      {
        version: "3.18.5",
        distTag: "latest",
        integrity: SAMPLE_INTEGRITY.integrity,
        commit: COMMIT,
        runId: "42",
      },
      {
        token: "",
        fetchImpl: (async () => {
          called = true;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
        log: (line) => logs.push(line),
      },
    );
    expect(result.dispatched).toBe(false);
    expect(result.skipped).toBe(true);
    expect(called).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toStartWith("::notice::");
  });

  test("sends repository_dispatch to floor/md3.io when token is present and never logs the token", async () => {
    const secret = "ghp_super_secret_token_never_logged";
    const logs: string[] = [];
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const result = await dispatchToMd3io(
      {
        version: "3.18.5",
        distTag: "latest",
        integrity: SAMPLE_INTEGRITY.integrity,
        commit: COMMIT,
        runId: "777",
      },
      {
        token: secret,
        fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
          seenUrl = String(url);
          seenInit = init;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
        log: (line) => logs.push(line),
      },
    );
    expect(result.dispatched).toBe(true);
    expect(result.status).toBe(204);
    expect(seenUrl).toBe("https://api.github.com/repos/floor/md3.io/dispatches");
    expect(seenInit?.method).toBe("POST");
    expect(JSON.parse(String(seenInit?.body))).toEqual(result.payload);
    for (const line of logs) {
      expect(line).not.toContain(secret);
    }
  });

  test("builds the material-next-pushed payload with commit and runId only", () => {
    expect(buildNextDispatchPayload({ commit: COMMIT, runId: 12345 })).toEqual({
      event_type: "material-next-pushed",
      client_payload: { commit: COMMIT, runId: "12345" },
    });
    expect(() => buildNextDispatchPayload({ commit: "abc123", runId: "1" })).toThrow("invalid 40-hex commit");
    expect(() => buildNextDispatchPayload({ commit: COMMIT, runId: "0" })).toThrow("invalid runId");
    expect(() => buildNextDispatchPayload({ commit: COMMIT, runId: "not-a-run" })).toThrow("invalid runId");
  });

  test("dispatchNextToMd3io skips cleanly without a token and sends the commit payload with one", async () => {
    const logs: string[] = [];
    let called = false;
    const skipped = await dispatchNextToMd3io(
      { commit: COMMIT, runId: "55" },
      {
        token: "",
        fetchImpl: (async () => {
          called = true;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
        log: (line) => logs.push(line),
      },
    );
    expect(skipped.dispatched).toBe(false);
    expect(skipped.skipped).toBe(true);
    expect(called).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toStartWith("::notice::");

    const secret = "ghp_super_secret_token_never_logged";
    const sentLogs: string[] = [];
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const sent = await dispatchNextToMd3io(
      { commit: COMMIT, runId: "777" },
      {
        token: secret,
        fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
          seenUrl = String(url);
          seenInit = init;
          return new Response(null, { status: 204 });
        }) as unknown as typeof fetch,
        log: (line) => sentLogs.push(line),
      },
    );
    expect(sent.dispatched).toBe(true);
    expect(sent.status).toBe(204);
    expect(seenUrl).toBe("https://api.github.com/repos/floor/md3.io/dispatches");
    expect(seenInit?.method).toBe("POST");
    expect(JSON.parse(String(seenInit?.body))).toEqual({
      event_type: "material-next-pushed",
      client_payload: { commit: COMMIT, runId: "777" },
    });
    for (const line of sentLogs) {
      expect(line).not.toContain(secret);
    }
  });
});

describe("workflow wiring: pack once, tarball integrity, preview heap, and notify-md3io", () => {
  test("ci.yml packs and uploads the release-candidate-package artifact with sha512 and integrity", async () => {
    const ci = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as WorkflowDoc;
    const pkgJob = ci.jobs["package"]!;
    const packStep = pkgJob.steps.find((s) => s.name === "Pack release candidate tarball");
    const uploadStep = pkgJob.steps.find((s) => s.name === "Upload release candidate tarball");
    expect(packStep).toBeDefined();
    expect(packStep?.run).toContain("npm pack --pack-destination ../analysis/release-candidate");
    expect(packStep?.run).toContain("release-tarball.json");
    expect(uploadStep?.with?.name).toBe("release-candidate-package");
  });

  test("publish.yml reuses the release candidate tarball and verifies published integrity equals artifact integrity", async () => {
    const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as WorkflowDoc;

    const releaseVerify = publish.jobs["release-verify"]!;
    const reuseStep = releaseVerify.steps.find((s) => s.name === "Reuse release candidate tarball from verified CI");
    expect(reuseStep).toBeDefined();
    expect(reuseStep?.run).toContain("release-candidate-package");
    expect(reuseStep?.run).toContain("meta.sha512 !== sha512 || meta.integrity !== integrity");
    expect(releaseVerify.outputs?.tarball_integrity).toContain("integrity");

    const releasePublish = publish.jobs["release-publish"]!;
    const pubStep = releasePublish.steps.find((s) => s.name === "Publish the tarball");
    expect(pubStep?.env?.EXPECTED_SHA512).toBe("${{ needs.release-verify.outputs.tarball_sha512 }}");
    expect(pubStep?.env?.EXPECTED_INTEGRITY).toBe("${{ needs.release-verify.outputs.tarball_integrity }}");
    expect(pubStep?.run).toContain("tarball integrity mismatch");
    expect(releasePublish.outputs?.integrity).toBe("${{ steps.publish.outputs.integrity }}");
  });

  test("publish.yml has no preview publish jobs and no job on a next push writes to npm", async () => {
    const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as WorkflowDoc;
    for (const name of ["preview-verify", "preview-publish", "preview-dist-tags"]) {
      expect(publish.jobs[name], name).toBeUndefined();
    }
    expect(publish.jobs["preview-heap"]).toBeDefined();
    expect(publish.jobs["notify-md3io-next"]).toBeDefined();
    for (const [name, job] of Object.entries(publish.jobs)) {
      if (!(job.if ?? "").includes("refs/heads/next")) continue;
      expect(job.permissions?.["id-token"], `${name} must not hold an OIDC token`).toBeUndefined();
      for (const step of job.steps) {
        expect(step.run ?? "", `${name}: ${step.name}`).not.toMatch(/\bnpm\s+(publish|dist-tag)\b/);
      }
    }
  });

  test("preview-heap runs on next pushes without a published preview version and uploads its report", async () => {
    const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as WorkflowDoc;
    const heapJob = publish.jobs["preview-heap"]!;
    expect(heapJob).toBeDefined();
    expect(heapJob.if).toBe("github.repository == 'floor/material' && github.event_name == 'push' && github.ref == 'refs/heads/next' && !github.event.deleted");
    expect(heapJob.needs).toBeUndefined();
    expect(heapJob.permissions).toEqual({ contents: "read" });
    expect(heapJob.environment).toBeUndefined();
    // The job runs in the Playwright container, where the checked-out tree is
    // owned by another uid: the build must not call git rev-parse HEAD.
    const buildStep = heapJob.steps.find((s) => s.run === "bun run build");
    expect(buildStep?.env?.MTRL_CATALOGUE_COMMIT).toBe("${{ github.sha }}");
    const heapStep = heapJob.steps.find((s) => s.name === "Measure heap budgets for preview");
    expect(heapStep?.run).toContain("heap-budgets:check -- --write");
    expect(heapStep?.run).toContain("--output-dir=\"analysis/preview-heap\"");
    expect(heapStep?.run).not.toContain("--version=");
    expect(heapStep?.env?.VERSION).toBeUndefined();
    const uploadStep = heapJob.steps.find((s) => s.name === "Upload preview heap report");
    expect(uploadStep?.with?.name).toBe("preview-heap-report");
    expect(uploadStep?.with?.path).toBe("analysis/preview-heap/heap-budgets.json");
    for (const step of heapJob.steps) {
      expect(step.run ?? "").not.toMatch(/\bnpm\s+(publish|dist-tag)\b/);
    }
  });

  test("notify-md3io dispatches only stable releases after release-publish and release-dist-tags", async () => {
    const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as WorkflowDoc;
    const notify = publish.jobs["notify-md3io"]!;
    expect(notify).toBeDefined();
    expect(notify.needs).toEqual(["release-publish", "release-dist-tags"]);
    expect(notify.permissions).toEqual({ contents: "read" });
    expect(notify.permissions?.["id-token"]).toBeUndefined();
    expect(notify.environment).toBeUndefined();
    expect(notify.if).toContain("needs.release-publish.result == 'success' && needs.release-dist-tags.result == 'success'");
    expect(notify.if).not.toContain("preview");

    const dispatchStep = notify.steps.find((s) => s.name === "Dispatch material-published to floor/md3.io");
    expect(dispatchStep?.run).toBe("bun scripts/notify-md3io.ts");
    expect(dispatchStep?.env).toEqual({
      MD3IO_DISPATCH_TOKEN: "${{ secrets.MD3IO_DISPATCH_TOKEN }}",
      MD3IO_REPOSITORY: "floor/md3.io",
      DISPATCH_VERSION: "${{ needs.release-publish.outputs.version }}",
      DISPATCH_DIST_TAG: "latest",
      DISPATCH_INTEGRITY: "${{ needs.release-publish.outputs.integrity }}",
      DISPATCH_COMMIT: "${{ github.sha }}",
      DISPATCH_RUN_ID: "${{ github.run_id }}",
    });
    for (const step of notify.steps) {
      expect(step.run ?? "").not.toMatch(/\bnpm\s+(publish|dist-tag)\b/);
    }
  });

  test("notify-md3io-next dispatches the next commit on every next push", async () => {
    const publish = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as WorkflowDoc;
    const job = publish.jobs["notify-md3io-next"]!;
    expect(job).toBeDefined();
    expect(job.if).toBe("github.repository == 'floor/material' && github.event_name == 'push' && github.ref == 'refs/heads/next' && !github.event.deleted");
    expect(job.needs).toBeUndefined();
    expect(job.permissions).toEqual({ contents: "read" });
    expect(job.permissions?.["id-token"]).toBeUndefined();
    expect(job.environment).toBeUndefined();
    const dispatchStep = job.steps.find((s) => s.name === "Dispatch material-next-pushed to floor/md3.io");
    expect(dispatchStep?.run).toBe("bun scripts/notify-md3io.ts next");
    expect(dispatchStep?.env).toEqual({
      MD3IO_DISPATCH_TOKEN: "${{ secrets.MD3IO_DISPATCH_TOKEN }}",
      MD3IO_REPOSITORY: "floor/md3.io",
      DISPATCH_COMMIT: "${{ github.sha }}",
      DISPATCH_RUN_ID: "${{ github.run_id }}",
    });
    for (const step of job.steps) {
      expect(step.run ?? "").not.toMatch(/\bnpm\s+(publish|dist-tag)\b/);
    }
  });
});
