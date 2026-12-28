import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderOutsideComment } from "../../scripts/outside-comment";
import {
  auditOutsideComments,
  auditRepository,
  createReadOnlyGitHubAuditReader,
  main,
  type AuditPull,
  type AuditReader,
} from "../../scripts/outside-comment-audit";

const HEAD = "a".repeat(40);
const validBody = renderOutsideComment("answer", HEAD, "The change is factual.");

describe("scripts/outside-comment-audit.ts", () => {
  test("valid team markers pass; missing, forged, malformed and non-leading markers are flagged; outsiders are ignored", () => {
    const valid = auditOutsideComments(7, [
      { id: 1, author: "floor", body: validBody },
      { id: 2, author: "drjonze", body: validBody.replace("**Agent:** ...", "**Agent:** Model · role") },
      { id: 3, author: "github-actions[bot]", body: validBody },
      { id: 4, author: "stranger", body: "No marker here." },
    ]);
    expect(valid).toEqual([]);

    const markerLine = validBody.split("\n")[0]!;
    const findings = auditOutsideComments(7, [
      { id: 10, author: "floor", body: "No marker here." },
      { id: 11, author: "drjonze", body: validBody.replace("The change is factual.", "The change is factual. Extra.") },
      { id: 12, author: "github-actions[bot]", body: validBody.replace("moment=answer", "moment=unknown") },
      { id: 13, author: "floor", body: `Earlier text.\n${markerLine}\nThe change is factual.` },
      { id: 14, author: "floor", body: ` ${validBody}` },
      { id: 15, author: "outsider", body: "No marker here." },
    ]);
    expect(findings.map(item => [item.commentId, item.kind])).toEqual([
      [10, "missing"],
      [11, "forged"],
      [12, "malformed"],
      [13, "non-leading"],
      [14, "non-leading"],
    ]);
    expect(findings.every(item => item.pr === 7)).toBe(true);
  });

  test("auditRepository scans only outside PRs and only comments of ours", async () => {
    const pulls: AuditPull[] = [
      { number: 1, author: "outsider", authorAssociation: "CONTRIBUTOR" },
      { number: 2, author: "floor", authorAssociation: "MEMBER" },
      { number: 3, author: "outsider2", authorAssociation: "NONE" },
    ];
    const calls: string[] = [];
    const reader: AuditReader = {
      listPulls: async () => {
        calls.push("pulls");
        return pulls;
      },
      listComments: async (pr) => {
        calls.push(`comments:${pr}`);
        if (pr === 1) return [
          { id: 11, author: "floor", body: "Missing marker." },
          { id: 12, author: "stranger", body: "Outsider text." },
          { id: 13, author: "drjonze", body: validBody },
        ];
        if (pr === 2) return [{ id: 21, author: "floor", body: "Team PR comment without marker." }];
        return [{ id: 31, author: "github-actions[bot]", body: "Missing marker too." }];
      },
    };
    const report = await auditRepository(reader);
    expect(calls).toEqual(["pulls", "comments:1", "comments:3"]);
    expect(report.scannedPulls).toBe(2);
    expect(report.scannedComments).toBe(4);
    expect(report.findings.map(item => [item.pr, item.commentId, item.author, item.kind])).toEqual([
      [1, 11, "floor", "missing"],
      [3, 31, "github-actions[bot]", "missing"],
    ]);
  });

  test("the live audit reader uses GET reads only and never deletes or mutates", async () => {
    const requests: { method: string; url: string }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      requests.push({ method, url });
      if (url.includes("/pulls?")) {
        return Response.json([
          { number: 1, user: { login: "outsider", type: "User" }, author_association: "CONTRIBUTOR" },
          { number: 2, user: { login: "floor", type: "User" }, author_association: "MEMBER" },
        ]);
      }
      if (url.includes("/issues/1/comments")) {
        return Response.json([
          { id: 10, user: { login: "floor", type: "User" }, body: "Missing marker." },
          { id: 11, user: { login: "outsider", type: "User" }, body: "Outsider." },
        ]);
      }
      return Response.json([]);
    }) as typeof fetch;
    try {
      const reader = createReadOnlyGitHubAuditReader({
        GITHUB_TOKEN: "test-token",
        GITHUB_REPOSITORY: "floor/material",
        GITHUB_API_URL: "http://127.0.0.1:9",
      });
      const report = await auditRepository(reader);
      expect(report.findings.map(item => [item.pr, item.commentId])).toEqual([[1, 10]]);
      expect(requests.length).toBeGreaterThanOrEqual(2);
      expect(requests.every(request => request.method === "GET")).toBe(true);
      expect(requests.some(request => /delete|patch|put|minimize/i.test(request.url))).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("the audit CLI fails the workflow step on findings and passes on a clean repository", async () => {
    const logs: string[] = [];
    const failingReader: AuditReader = {
      listPulls: async () => [{ number: 1, author: "outsider", authorAssociation: "CONTRIBUTOR" }],
      listComments: async () => [{ id: 10, author: "floor", body: "Missing marker." }],
    };
    const code = await main({}, failingReader, {
      stdout: line => logs.push(line),
      stderr: line => logs.push(line),
    });
    expect(code).toBe(1);
    expect(logs.join("\n")).toContain("::error");
    expect(logs.join("\n")).toContain("#1");
    expect(logs.join("\n")).toContain("10");

    const cleanReader: AuditReader = {
      listPulls: async () => [{ number: 1, author: "outsider", authorAssociation: "CONTRIBUTOR" }],
      listComments: async () => [{ id: 11, author: "floor", body: validBody }],
    };
    const cleanLogs: string[] = [];
    const cleanCode = await main({}, cleanReader, {
      stdout: line => cleanLogs.push(line),
      stderr: line => cleanLogs.push(line),
    });
    expect(cleanCode).toBe(0);
    expect(cleanLogs.join("\n")).not.toContain("::error");
  });

  test("audit workflow is read-only, pinned, and never checks out or writes comments", () => {
    const workflow = readFileSync(resolve(import.meta.dir, "../../.github/workflows/outside-comment-audit.yml"), "utf8");
    expect(workflow).toContain("oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6");
    expect(workflow).toContain("bun-version: \"1.4.5\"");
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("issues: read");
    expect(workflow).toContain("pull-requests: read");
    expect(workflow).not.toMatch(/^\s*(?:issues|pull-requests|contents|statuses|checks|actions):\s*write/m);
    expect(workflow).not.toContain("actions/checkout");
    expect(workflow).toContain("issue_comment");
    expect(workflow).toContain("GITHUB_WORKFLOW_SHA/scripts/outside-comment.ts");
    expect(workflow).toContain("GITHUB_WORKFLOW_SHA/scripts/outside-comment-audit.ts");
    expect(workflow).not.toMatch(/\b(?:DELETE|PATCH|PUT)\b/);
  });
});
