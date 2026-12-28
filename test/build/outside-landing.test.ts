import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  OPERATOR_REQUEST_ENV,
  operatorRequestMarker,
  reconcileOutsideLanding,
  runOutsideLanding,
  signAskMarker,
} from "../../scripts/outside-landing";
import type { MergeEvidenceReport, MergeEvidenceRules } from "../../scripts/merge-evidence";

const head = "a".repeat(40);
const otherHead = "b".repeat(40);

const rules = {
  repository: "floor/material",
  labs: {
    Alpha: { models: ["Alpha"] },
    Beta: { models: ["Beta"] },
    Gamma: { models: ["Gamma"] },
    Delta: { models: ["Delta"] },
  },
} as unknown as MergeEvidenceRules;

const signGap = "cross-lab signatures at head (core lane): need 2 distinct lab(s), have 0 (none)";

const report = (overrides: Partial<MergeEvidenceReport> = {}): MergeEvidenceReport => ({
  repository: "floor/material",
  pr: 42,
  head,
  pull: {
    number: 42,
    state: "open",
    draft: false,
    body: "Carries #99",
    base: { ref: "next", sha: "c".repeat(40) },
    head: { sha: head },
  },
  result: {
    ok: false,
    pending: true,
    gaps: [signGap],
    missing: [signGap],
    refused: [],
    lane: "core",
    reviewerLabs: [],
    authorLabs: ["Alpha"],
    fullCi: ["123"],
    behindBy: 0,
  },
  details: {
    gateLog: { commentId: 555, author: "github-actions[bot]", head },
    reviewerSigns: [],
  },
  comments: [],
  ...overrides,
});

const readyReport = (overrides: Partial<MergeEvidenceReport> = {}): MergeEvidenceReport => report({
  result: {
    ok: true,
    pending: false,
    gaps: [],
    missing: [],
    refused: [],
    lane: "core",
    reviewerLabs: ["Beta", "Gamma"],
    authorLabs: ["Alpha"],
    fullCi: ["123"],
    behindBy: 0,
  },
  details: {
    gateLog: { commentId: 555, author: "github-actions[bot]", head },
    reviewerSigns: [
      { lab: "Beta", commentId: 201, author: "beta-reviewer" },
      { lab: "Gamma", commentId: 202, author: "gamma-reviewer" },
    ],
  },
  ...overrides,
});

const api = () => {
  const calls: { method: string; args: unknown[] }[] = [];
  const comments: { pr: number; body: string }[] = [];
  return {
    calls,
    comments,
    all: {
      async createComment(pr: number, body: string) {
        calls.push({ method: "createComment", args: [pr, body] });
        comments.push({ pr, body });
        return { id: 900 + comments.length };
      },
    },
  };
};

describe("outside landing sign requests and operator merge requests", () => {
  test("a carry PR with a green exact-head gate log asks two non-author labs idempotently", async () => {
    const fake = api();
    const first = await reconcileOutsideLanding(report(), rules, fake.all);
    expect(first.action).toBe("sign-ask");
    expect(fake.comments).toHaveLength(1);
    const body = fake.comments[0]!.body;
    expect(body).toContain(signAskMarker(head));
    expect(body).toContain("Beta");
    expect(body).toContain("Delta");
    expect(body).not.toContain("Alpha");
    expect(fake.calls.map(call => call.method)).toEqual(["createComment"]);

    expect(body.startsWith(signAskMarker(head))).toBe(true);
    const rerun = await reconcileOutsideLanding(report({
      comments: [{ id: 1, author: "github-actions[bot]", authorType: "Bot", isMinimized: false, body }],
    }), rules, fake.all);
    expect(rerun.action).toBe("already-asked");
    expect(fake.comments).toHaveLength(1);
  });

  test("a new head asks again and leaves the old head request untouched", async () => {
    const fake = api();
    const oldBody = `${signAskMarker(otherHead)}\nEarlier request`;
    const current = report({
      comments: [{ id: 1, author: "github-actions[bot]", authorType: "Bot", isMinimized: false, body: oldBody }],
    });
    const outcome = await reconcileOutsideLanding(current, rules, fake.all);
    expect(outcome.action).toBe("sign-ask");
    expect(fake.comments).toHaveLength(1);
    expect(fake.comments[0]!.body).toContain(signAskMarker(head));
    expect(fake.comments[0]!.body).not.toContain(signAskMarker(otherHead));
    expect(current.comments[0]!.body).toBe(oldBody);
  });

  for (const [name, comment] of [
    ["stranger", { id: 1, author: "stranger", authorType: "User", isMinimized: false }],
    ["quoted", { id: 2, author: "github-actions[bot]", authorType: "Bot", isMinimized: false }],
    ["mid-body", { id: 3, author: "github-actions[bot]", authorType: "Bot", isMinimized: false }],
    ["minimized", { id: 4, author: "github-actions[bot]", authorType: "Bot", isMinimized: true }],
    ["unknown minimized", { id: 5, author: "github-actions[bot]", authorType: "Bot" }],
    ["wrong type", { id: 6, author: "github-actions[bot]", authorType: "User", isMinimized: false }],
  ] as [string, Record<string, unknown>][]) {
    const signMarker = signAskMarker(head);
    const signBody = name === "quoted" ? `> ${signMarker}\nEarlier`
      : name === "mid-body" ? `Earlier ${signMarker}\nNote`
        : `${signMarker}\nEarlier`;
    test(`sign-ask marker ignores ${name} comment`, async () => {
      const fake = api();
      const outcome = await reconcileOutsideLanding(report({
        comments: [{ ...comment, body: signBody }] as unknown as MergeEvidenceReport["comments"],
      }), rules, fake.all);
      expect(outcome.action).toBe("sign-ask");
      expect(fake.comments).toHaveLength(1);
      expect(fake.comments[0]!.body.startsWith(signMarker)).toBe(true);
    });

    const requestMarker = operatorRequestMarker(head);
    const requestBody = name === "quoted" ? `> ${requestMarker}\nEarlier`
      : name === "mid-body" ? `Earlier ${requestMarker}\nNote`
        : `${requestMarker}\nEarlier`;
    test(`merge-request marker ignores ${name} comment`, async () => {
      const fake = api();
      const outcome = await reconcileOutsideLanding(readyReport({
        comments: [{ ...comment, body: requestBody }] as unknown as MergeEvidenceReport["comments"],
      }), rules, fake.all, { operatorRequestEnabled: true });
      expect(outcome.action).toBe("merge-request");
      expect(fake.comments).toHaveLength(1);
      expect(fake.comments[0]!.body.startsWith(requestMarker)).toBe(true);
    });
  }

  test("one existing non-author sign asks only the remaining lab to reach two", async () => {
    const fake = api();
    const current = report({
      result: {
        ...report().result,
        reviewerLabs: ["Gamma"],
        missing: ["cross-lab signatures at head (core lane): need 2 distinct lab(s), have 1 (Gamma)"],
      },
    });
    const outcome = await reconcileOutsideLanding(current, rules, fake.all);
    expect(outcome.action).toBe("sign-ask");
    expect(fake.comments).toHaveLength(1);
    expect(fake.comments[0]!.body).toContain("Beta");
    expect(fake.comments[0]!.body).not.toContain("Gamma");
    expect(fake.comments[0]!.body).not.toContain("Alpha");
  });

  test("the author lab is never asked even when it is the only configured lab left", async () => {
    const fake = api();
    const authorOnly = {
      ...rules,
      labs: { Alpha: { models: ["Alpha"] } },
    } as unknown as MergeEvidenceRules;
    const outcome = await reconcileOutsideLanding(report(), authorOnly, fake.all);
    expect(outcome.action).toBe("wait");
    expect(fake.comments).toHaveLength(0);
    expect(outcome.reason).toContain("eligible");
  });

  test("refused, incomplete, non-sign and stale-head evidence never asks", async () => {
    const cases: MergeEvidenceReport[] = [
      report({
        result: { ...report().result, refused: ["gate log: missing row"], gaps: ["gate log: missing row", signGap] },
      }),
      report({
        result: {
          ...report().result,
          missing: [signGap, "PR is a draft"],
          gaps: [signGap, "PR is a draft"],
        },
      }),
      report({
        result: { ...report().result, pending: true, missing: [], gaps: [] },
      }),
      report({
        result: { ...report().result, missing: [], gaps: [], refused: [] },
      }),
      report({ details: { gateLog: { commentId: 555, author: "github-actions[bot]", head: otherHead }, reviewerSigns: [] } }),
      report({ details: { gateLog: null, reviewerSigns: [] } }),
      report({ pull: { ...report().pull, head: { sha: otherHead } } }),
      report({ staleReason: "PR head moved" }),
      report({ pull: { ...report().pull, body: "No carried pull here" } }),
    ];
    for (const current of cases) {
      const fake = api();
      const outcome = await reconcileOutsideLanding(current, rules, fake.all);
      expect(fake.comments).toHaveLength(0);
      expect(outcome.action).not.toBe("sign-ask");
      if (current.pull.body && current.pull.body.startsWith("Carries")) {
        expect(outcome.action).toBe("wait");
        expect(outcome.reason).toBeTruthy();
      }
    }
  });

  test("both signs and all gates green with the switch off writes nothing and says the switch is off", async () => {
    const fake = api();
    const outcome = await reconcileOutsideLanding(readyReport(), rules, fake.all, {
      operatorRequestEnabled: false,
    });
    expect(fake.comments).toHaveLength(0);
    expect(outcome.action).toBe("wait");
    expect(outcome.reason).toContain(OPERATOR_REQUEST_ENV);
    expect(outcome.reason).toMatch(/off|not enabled/i);

    const logs: string[] = [];
    const result = await runOutsideLanding({}, {
      rules,
      api: fake.all,
      log: line => logs.push(line),
      loadEvidence: async (_env, onReport) => {
        await onReport(readyReport());
        return 0;
      },
    });
    expect(result).toBe(0);
    expect(fake.comments).toHaveLength(0);
    expect(logs.join("\n")).toContain(OPERATOR_REQUEST_ENV);
  });

  test("switch on writes one operator merge request with repository, PR, head, both signs and gate log id", async () => {
    const fake = api();
    const first = await reconcileOutsideLanding(readyReport(), rules, fake.all, {
      operatorRequestEnabled: true,
    });
    expect(first.action).toBe("merge-request");
    expect(fake.comments).toHaveLength(1);
    const body = fake.comments[0]!.body;
    expect(body).toContain(operatorRequestMarker(head));
    expect(body).toContain("floor/material");
    expect(body).toContain("#42");
    expect(body).toContain(head);
    expect(body).toContain("Beta");
    expect(body).toContain("201");
    expect(body).toContain("beta-reviewer");
    expect(body).toContain("Gamma");
    expect(body).toContain("202");
    expect(body).toContain("gamma-reviewer");
    expect(body).toContain("555");
    expect(fake.calls.map(call => call.method)).toEqual(["createComment"]);

    expect(body.startsWith(operatorRequestMarker(head))).toBe(true);
    const rerun = await reconcileOutsideLanding(readyReport({
      comments: [{ id: 7, author: "github-actions[bot]", authorType: "Bot", isMinimized: false, body }],
    }), rules, fake.all, { operatorRequestEnabled: true });
    expect(rerun.action).toBe("already-requested");
    expect(fake.comments).toHaveLength(1);
  });

  test("switch on waits instead of writing when sign or gate-log details are incomplete", async () => {
    const cases: MergeEvidenceReport[] = [
      readyReport({
        details: {
          ...readyReport().details,
          reviewerSigns: [
            { lab: "Beta", commentId: 201, author: "beta-reviewer" },
            { lab: "Gamma", commentId: null, author: "gamma-reviewer" },
          ],
        },
      }),
      readyReport({
        details: {
          ...readyReport().details,
          reviewerSigns: [
            { lab: "Beta", commentId: 201, author: null },
            { lab: "Gamma", commentId: 202, author: "gamma-reviewer" },
          ],
        },
      }),
      readyReport({
        details: {
          ...readyReport().details,
          gateLog: { commentId: null, author: "github-actions[bot]", head },
        },
      }),
      readyReport({
        result: { ...readyReport().result, reviewerLabs: ["Beta"], missing: [], gaps: [] },
      }),
      readyReport({
        result: { ...readyReport().result, missing: ["something else"], gaps: ["something else"] },
      }),
      readyReport({
        result: { ...readyReport().result, ok: false, pending: true, missing: [signGap], gaps: [signGap] },
      }),
    ];
    for (const current of cases) {
      const fake = api();
      const outcome = await reconcileOutsideLanding(current, rules, fake.all, {
        operatorRequestEnabled: true,
      });
      expect(fake.comments).toHaveLength(0);
      expect(outcome.action).toBe("wait");
      expect(outcome.reason).toBeTruthy();
    }
  });

  test("unreadable evidence or a failed report waits and says why with no writes", async () => {
    const fake = api();
    const logs: string[] = [];
    const code = await runOutsideLanding({}, {
      rules,
      api: fake.all,
      log: line => logs.push(line),
      loadEvidence: async () => {
        throw new Error("network unavailable");
      },
    });
    expect(code).toBe(0);
    expect(fake.comments).toHaveLength(0);
    expect(logs.join("\n")).toContain("waiting");
    expect(logs.join("\n")).toContain("network unavailable");

    const noReportLogs: string[] = [];
    const noReport = await runOutsideLanding({}, {
      rules,
      api: fake.all,
      log: line => noReportLogs.push(line),
      loadEvidence: async () => 0,
    });
    expect(noReport).toBe(0);
    expect(fake.comments).toHaveLength(0);
    expect(noReportLogs.join("\n")).toContain("waiting");
    expect(noReportLogs.join("\n")).toContain("no evidence report");
  });

  test("a comment write failure waits and says why without retrying", async () => {
    const logs: string[] = [];
    let attempts = 0;
    const broken = {
      async createComment() {
        attempts++;
        throw new Error("comment API returned 500");
      },
    };
    const code = await runOutsideLanding({}, {
      rules,
      api: broken,
      log: line => logs.push(line),
      loadEvidence: async (_env, onReport) => {
        await onReport(report());
        return 0;
      },
    });
    expect(code).toBe(0);
    expect(attempts).toBe(1);
    expect(logs.join("\n")).toContain("waiting");
    expect(logs.join("\n")).toContain("comment API returned 500");
  });

  test("the workflow only runs relevant events, pins setup-bun and has no merge, status or check permissions", () => {
    const workflow = readFileSync(".github/workflows/outside-landing.yml", "utf8");
    expect(workflow).toContain("oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6");
    expect(workflow).toContain("bun-version: \"1.4.5\"");
    expect(workflow).toContain("actions: read");
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("issues: write");
    expect(workflow).toContain("pull-requests: read");
    expect(workflow).not.toMatch(/^\s*statuses:/m);
    expect(workflow).not.toMatch(/^\s*checks:/m);
    expect(workflow).not.toMatch(/^\s*pull-requests:\s*write/m);
    expect(workflow).not.toMatch(/^\s*contents:\s*write/m);
    expect(workflow).not.toContain("actions/checkout");
    expect(workflow).toContain("issue_comment");
    expect(workflow).toContain("workflow_run");
    expect(workflow).toContain("OUTSIDE_LANDING_OPERATOR_REQUEST");
  });
});
