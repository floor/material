// test/build/combined-stylesheet-pins.test.ts
import { describe, expect, test } from "bun:test";

import { releaseBaselineDiff } from "../../scripts/check-combined-stylesheet-pins";
import { formatTrackingComment, renderReport, syncTrackingComment, type TrackingApi, type TrackingComment, type TrackingIssue } from "../../scripts/report-release-baseline";
import { defaultPayloadDrift } from "../../scripts/stylesheet-pins";

const pinned = {
  "elements/styles.js": "combined elements",
  "styles.css": "combined CSS",
  "styles/menu.css": "menu CSS",
  "components/menu/features/keyboard.js": "menu keyboard",
};

describe("pull request stylesheet pins", () => {
  test("allows both combined payloads to change", () => {
    expect(defaultPayloadDrift({
      ...pinned, "elements/styles.js": "updated elements", "styles.css": "updated CSS",
    }, pinned)).toEqual([]);
  });

  test("still checks component hashes and the default payload inventory", () => {
    const changed = {
      "elements/styles.js": "updated elements",
      "styles/menu.css": "updated menu",
      "components/menu/features/keyboard.js": "updated keyboard",
      "styles/new.css": "added payload",
    };
    expect(defaultPayloadDrift(changed, pinned)).toEqual([
      "~ components/menu/features/keyboard.js: updated keyboard",
      "- styles.css",
      "~ styles/menu.css: updated menu",
      "+ styles/new.css: added payload",
    ]);
  });
});

type Step = { run?: string; if?: string; "continue-on-error"?: boolean };
type Job = {
  if?: string;
  needs?: string | string[];
  steps: Step[];
  "continue-on-error"?: boolean;
};
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> };

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const readWorkflow = async (name: string): Promise<Workflow> =>
  YAML.parse(await Bun.file(`.github/workflows/${name}.yml`).text()) as Workflow;
const command = "bun run combined-stylesheet-pins:check";

const expectStrictCheck = (job: Job) => {
  const steps = job.steps.filter(step => step.run === command);
  expect(steps).toHaveLength(1);
  const step = steps[0]!;
  const buildIndex = job.steps.findIndex(candidate => candidate.run === "bun run build");
  expect(buildIndex).toBeGreaterThanOrEqual(0);
  expect(job.steps.indexOf(step)).toBeGreaterThan(buildIndex);
  expect(step.if).toBeUndefined();
  expect(step["continue-on-error"]).toBeUndefined();
  expect(job["continue-on-error"]).toBeUndefined();
};

describe("combined stylesheet pin workflows", () => {
  test("checks nightly or on demand on main after building", async () => {
    const workflow = await readWorkflow("combined-stylesheet-pins");
    expect(Object.keys(workflow.on)).toEqual(["schedule", "workflow_dispatch"]);
    expect(workflow.on.schedule).toHaveLength(1);
    expect(workflow.jobs.verify!.if).toBe("github.ref == 'refs/heads/main'");
    expectStrictCheck(workflow.jobs.verify!);
  });

  test("requires the check in release verification before staging the package", async () => {
    const workflow = await readWorkflow("publish");
    const verify = workflow.jobs.verify!;
    expect(verify.if).toBe("github.event_name == 'push' && github.ref_type == 'tag' && !github.event.deleted");
    expectStrictCheck(verify);
    const checkIndex = verify.steps.findIndex(step => step.run === command);
    const stageIndex = verify.steps.findIndex(step => step.run === "bun scripts/stage-package.ts");
    expect(stageIndex).toBeGreaterThan(checkIndex);
    expect(workflow.jobs.publish!.needs).toBe("verify");
  });

  test("keeps the packed Sass check in pull request CI", async () => {
    const workflow = await readWorkflow("ci");
    const runs = Object.values(workflow.jobs).flatMap(job => job.steps.map(step => step.run));
    expect(runs).toContain("bun run styles-package:check");
    // An ordinary pull request does not run the combined pins: they are
    // verified nightly and at publish. A release candidate does, where it is
    // tested: a release into a branch the nightly does not cover was tagged
    // with combined pins nothing had checked.
    const steps = Object.values(workflow.jobs).flatMap(job => job.steps as { run?: string; if?: string }[]).filter(step => step.run === command);
    expect(steps.map(step => step.if)).toEqual(["steps.release.outputs.candidate == 'true'"]);
  });
});

describe("release-owned stylesheet baseline", () => {
  test("the PR baseline holds per-file payload pins only; release-owned values live in the release baseline", async () => {
    const pr = await Bun.file("scripts/fixtures/sass-config-baseline.json").json() as { payloads: Record<string, string>; sources?: unknown };
    expect(Object.keys(pr.payloads).length).toBeGreaterThan(1000);
    expect(pr.payloads["styles.css"]).toBeUndefined();
    expect(pr.payloads["elements/styles.js"]).toBeUndefined();
    expect(pr.sources).toBeUndefined();
    const release = await Bun.file("scripts/fixtures/sass-config-release-baseline.json").json() as {
      payloads: Record<string, string>; sources: Record<string, string>; contrastSplit: unknown; ssr: unknown; buildInputs: unknown;
    };
    expect(Object.keys(release.payloads).sort()).toEqual(["elements/styles.js", "styles.css"]);
    expect(Object.keys(release.sources)).toContain("main");
    expect(release.contrastSplit).toBeTruthy();
    expect(release.ssr).toBeTruthy();
    expect(release.buildInputs).toBeTruthy();
  });

  test("the diff lists changed release values", () => {
    expect(releaseBaselineDiff({ sources: { main: "new" }, ssr: { modes: { inline: "a" } } }, { sources: { main: "old" }, ssr: { modes: { inline: "a" } } }))
      .toEqual(['~ sources.main: "old" -> "new"']);
    expect(releaseBaselineDiff({ sources: {} }, { sources: {} })).toEqual([]);
  });

  test("the nightly on next posts the release baseline report without gating", async () => {
    const workflow = await readWorkflow("ci");
    const steps = Object.values(workflow.jobs).flatMap(job => job.steps as { run?: string; if?: string }[]);
    const report = steps.find(step => step.run === "bun run release-baseline:report");
    expect(report).toBeDefined();
    expect(report!.if).toContain("github.event_name == 'schedule'");
  });
});

describe("release baseline tracking comment", () => {
  class FakeTrackingApi implements TrackingApi {
    issues: TrackingIssue[] = [];
    comments = new Map<number, TrackingComment[]>();
    createdComments: { issue: number; body: string }[] = [];
    updatedComments: { id: number; body: string }[] = [];
    private nextIssue = 1;
    private nextComment = 1;
    async listOpenIssues(): Promise<TrackingIssue[]> { return this.issues; }
    async createIssue(title: string, _body: string): Promise<{ number: number }> {
      const issue = { number: this.nextIssue++, title };
      this.issues.push(issue);
      this.comments.set(issue.number, []);
      return issue;
    }
    async listComments(issue: number): Promise<TrackingComment[]> { return this.comments.get(issue) ?? []; }
    async createComment(issue: number, body: string): Promise<unknown> {
      const comment = { id: this.nextComment++, body };
      this.comments.get(issue)!.push(comment);
      this.createdComments.push({ issue, body });
      return comment;
    }
    async updateComment(id: number, body: string): Promise<unknown> {
      for (const comments of this.comments.values()) {
        const comment = comments.find(candidate => candidate.id === id);
        if (comment) comment.body = body;
      }
      this.updatedComments.push({ id, body });
      return {};
    }
  }

  test("posts one comment on one tracking issue and edits it only when the diff changes", async () => {
    const api = new FakeTrackingApi();
    expect(await syncTrackingComment(api, renderReport(["~ sources.main: old -> new"]))).toBe("created");
    expect(api.issues).toHaveLength(1);
    expect(api.createdComments).toHaveLength(1);
    expect(api.createdComments[0]!.body).toBe(formatTrackingComment(renderReport(["~ sources.main: old -> new"])));
    expect(api.createdComments[0]!.body).toContain("<!-- material-nightly-release-baseline -->");
    expect(await syncTrackingComment(api, renderReport(["~ sources.main: old -> new"]))).toBe("unchanged");
    expect(api.createdComments).toHaveLength(1);
    expect(api.updatedComments).toEqual([]);
    expect(await syncTrackingComment(api, renderReport(["~ sources.main: old -> newer"]))).toBe("updated");
    expect(api.createdComments).toHaveLength(1);
    expect(api.updatedComments).toHaveLength(1);
    expect(api.updatedComments[0]!.body).toContain("old -> newer");
    expect(api.comments.get(1)).toHaveLength(1);
  });
});
