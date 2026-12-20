import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  diffVerdicts,
  formatFlakeIssueBody,
  formatJobSummary,
  mergeFlakeHistory,
  parseCompareTable,
  parseFlakeIssueHistory,
  parsePlaywrightJson,
  parsePlaywrightJunit,
  selectPreviousRun,
  type CheckRecord,
  type RunComparisonMeta,
  type WorkflowRunSummary,
} from "../../scripts/flake-tracker";

const WORKFLOW_PATH = resolve(import.meta.dir, "../../.github/workflows/flake-tracker.yml");

const BASE_META: RunComparisonMeta = {
  workflowLabel: "CI (nightly)",
  repository: "floor/material",
  currentRunId: 2002,
  currentRunUrl: "https://github.com/floor/material/actions/runs/2002",
  currentHeadSha: "bbbbbbb222222222222222222222222222222222",
  previousRunId: 2001,
  previousRunUrl: "https://github.com/floor/material/actions/runs/2001",
  previousHeadSha: "aaaaaaa111111111111111111111111111111111",
  comparedAt: "2026-12-20T04:15:00Z",
};

describe("flake-tracker parsers", () => {
  test("parses Playwright JSON reports into normalized check records", () => {
    const report = {
      suites: [
        {
          title: "tooltip-matrix.pw.ts",
          file: "tooltip-matrix.pw.ts",
          suites: [
            {
              title: "tooltip positioning",
              file: "tooltip-matrix.pw.ts",
              specs: [
                {
                  title: "places rich tooltip above anchor",
                  file: "tooltip-matrix.pw.ts",
                  tests: [
                    {
                      projectName: "chromium",
                      status: "expected",
                      results: [{ status: "passed" }],
                    },
                    {
                      projectName: "firefox",
                      status: "unexpected",
                      results: [
                        {
                          status: "failed",
                          error: { message: "\x1b[31mError: expected 12 to be 16\x1b[0m\n    at spec" },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          title: "on-demand/drift-1040.pw.ts",
          file: "on-demand/drift-1040.pw.ts",
          specs: [
            {
              title: "stays stable",
              file: "on-demand/drift-1040.pw.ts",
              tests: [
                {
                  projectName: "webkit",
                  status: "skipped",
                  results: [{ status: "skipped" }],
                },
              ],
            },
          ],
        },
      ],
    };

    const records = parsePlaywrightJson(report);
    expect(records).toEqual([
      {
        id: "browser-checks/tooltip-matrix.pw.ts :: tooltip positioning > places rich tooltip above anchor [chromium]",
        name: "tooltip positioning > places rich tooltip above anchor",
        project: "chromium",
        specPath: "browser-checks/tooltip-matrix.pw.ts",
        scriptPath: "scripts/check-tooltip-matrix.ts",
        verdict: "passed",
      },
      {
        id: "browser-checks/tooltip-matrix.pw.ts :: tooltip positioning > places rich tooltip above anchor [firefox]",
        name: "tooltip positioning > places rich tooltip above anchor",
        project: "firefox",
        specPath: "browser-checks/tooltip-matrix.pw.ts",
        scriptPath: "scripts/check-tooltip-matrix.ts",
        verdict: "failed",
        detail: "Error: expected 12 to be 16",
      },
      {
        id: "browser-checks/on-demand/drift-1040.pw.ts :: stays stable [webkit]",
        name: "stays stable",
        project: "webkit",
        specPath: "browser-checks/on-demand/drift-1040.pw.ts",
        scriptPath: "scripts/check-drift-1040.ts",
        verdict: "skipped",
      },
    ]);
  });

  test("parses Playwright JUnit XML reports including failures, timeouts, and skipped tests", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites id="" name="" tests="4" failures="2" skipped="1" errors="0" time="14.2">
  <testsuite name="menu-focus-ring.pw.ts" timestamp="2026-12-20T03:20:00.000Z" hostname="chromium" tests="3" failures="2" skipped="0" time="10.1">
    <testcase name="renders focus ring &amp; stays visible" classname="menu-focus-ring.pw.ts" time="1.2"/>
    <testcase name="moves focus on ArrowDown" classname="menu-focus-ring.pw.ts" time="2.4">
      <failure message="menu-focus-ring.pw.ts:44:5 moves focus on ArrowDown" type="FAILURE">
        <![CDATA[AssertionError: expected button to be focused]]>
      </failure>
    </testcase>
    <testcase name="closes on Escape" classname="menu-focus-ring.pw.ts" time="30.0">
      <failure message="Test timeout of 30000ms exceeded." type="FAILURE"/>
    </testcase>
  </testsuite>
  <testsuite name="listbox-forced-colors.pw.ts" hostname="webkit" tests="1" failures="0" skipped="1" time="0.1">
    <testcase name="high contrast outline" classname="listbox-forced-colors.pw.ts" time="0.0">
      <skipped/>
    </testcase>
  </testsuite>
</testsuites>`;

    const records = parsePlaywrightJunit(xml);
    expect(records).toEqual([
      {
        id: "browser-checks/menu-focus-ring.pw.ts :: renders focus ring & stays visible [chromium]",
        name: "renders focus ring & stays visible",
        project: "chromium",
        specPath: "browser-checks/menu-focus-ring.pw.ts",
        scriptPath: "scripts/check-menu-focus-ring.ts",
        verdict: "passed",
      },
      {
        id: "browser-checks/menu-focus-ring.pw.ts :: moves focus on ArrowDown [chromium]",
        name: "moves focus on ArrowDown",
        project: "chromium",
        specPath: "browser-checks/menu-focus-ring.pw.ts",
        scriptPath: "scripts/check-menu-focus-ring.ts",
        verdict: "failed",
        detail: "menu-focus-ring.pw.ts:44:5 moves focus on ArrowDown",
      },
      {
        id: "browser-checks/menu-focus-ring.pw.ts :: closes on Escape [chromium]",
        name: "closes on Escape",
        project: "chromium",
        specPath: "browser-checks/menu-focus-ring.pw.ts",
        scriptPath: "scripts/check-menu-focus-ring.ts",
        verdict: "timedOut",
        detail: "Test timeout of 30000ms exceeded.",
      },
      {
        id: "browser-checks/listbox-forced-colors.pw.ts :: high contrast outline [webkit]",
        name: "high contrast outline",
        project: "webkit",
        specPath: "browser-checks/listbox-forced-colors.pw.ts",
        scriptPath: "scripts/check-listbox-forced-colors.ts",
        verdict: "skipped",
      },
    ]);
  });

  test("parses pw-compare pairs.tsv and markdown compare tables", () => {
    const tsv = [
      "PAIR\tcarousel-fluid-sweep\tscript=passed\tchromium=passed\tfirefox=skipped\twebkit=passed\t12s/11s\tequal",
      "PAIR\ttooltip-matrix\tscript=passed\tchromium=passed\tfirefox=failed\twebkit=-\t8s/9s\tDIFFERS: the script passes, the spec is failed in firefox: timeout",
      "PAIR\tmenu-focus\tscript=FAILED\tchromium=timedOut\tfirefox=-\twebkit=-\t3s/3s\tDIFFERS: script failed",
    ].join("\n");

    const fromTsv = parseCompareTable(tsv);
    expect(fromTsv).toEqual([
      {
        id: "carousel-fluid-sweep [script]",
        name: "carousel-fluid-sweep",
        project: "script",
        specPath: "browser-checks/carousel-fluid-sweep.pw.ts",
        scriptPath: "scripts/check-carousel-fluid-sweep.ts",
        verdict: "passed",
      },
      {
        id: "carousel-fluid-sweep [chromium]",
        name: "carousel-fluid-sweep",
        project: "chromium",
        specPath: "browser-checks/carousel-fluid-sweep.pw.ts",
        scriptPath: "scripts/check-carousel-fluid-sweep.ts",
        verdict: "passed",
      },
      {
        id: "carousel-fluid-sweep [firefox]",
        name: "carousel-fluid-sweep",
        project: "firefox",
        specPath: "browser-checks/carousel-fluid-sweep.pw.ts",
        scriptPath: "scripts/check-carousel-fluid-sweep.ts",
        verdict: "skipped",
      },
      {
        id: "carousel-fluid-sweep [webkit]",
        name: "carousel-fluid-sweep",
        project: "webkit",
        specPath: "browser-checks/carousel-fluid-sweep.pw.ts",
        scriptPath: "scripts/check-carousel-fluid-sweep.ts",
        verdict: "passed",
      },
      {
        id: "tooltip-matrix [script]",
        name: "tooltip-matrix",
        project: "script",
        specPath: "browser-checks/tooltip-matrix.pw.ts",
        scriptPath: "scripts/check-tooltip-matrix.ts",
        verdict: "passed",
      },
      {
        id: "tooltip-matrix [chromium]",
        name: "tooltip-matrix",
        project: "chromium",
        specPath: "browser-checks/tooltip-matrix.pw.ts",
        scriptPath: "scripts/check-tooltip-matrix.ts",
        verdict: "passed",
      },
      {
        id: "tooltip-matrix [firefox]",
        name: "tooltip-matrix",
        project: "firefox",
        specPath: "browser-checks/tooltip-matrix.pw.ts",
        scriptPath: "scripts/check-tooltip-matrix.ts",
        verdict: "failed",
        detail: "DIFFERS: the script passes, the spec is failed in firefox: timeout",
      },
      {
        id: "menu-focus [script]",
        name: "menu-focus",
        project: "script",
        specPath: "browser-checks/menu-focus.pw.ts",
        scriptPath: "scripts/check-menu-focus.ts",
        verdict: "failed",
        detail: "DIFFERS: script failed",
      },
      {
        id: "menu-focus [chromium]",
        name: "menu-focus",
        project: "chromium",
        specPath: "browser-checks/menu-focus.pw.ts",
        scriptPath: "scripts/check-menu-focus.ts",
        verdict: "timedOut",
        detail: "DIFFERS: script failed",
      },
    ]);

    const markdown = [
      "## Script against spec at abc1234",
      "",
      "| check | script | chromium | firefox | webkit | seconds, script/spec | result |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| carousel-fluid-sweep | passed | passed | skipped | passed | 12s/11s | equal |",
      "| tooltip-matrix | passed | passed | failed | - | 8s/9s | DIFFERS: the script passes, the spec is failed in firefox: timeout |",
      "| menu-focus | FAILED | timedOut | - | - | 3s/3s | DIFFERS: script failed |",
    ].join("\n");

    expect(parseCompareTable(markdown)).toEqual(fromTsv);
  });
});

describe("flake-tracker diff logic", () => {
  const prevTsv = [
    "PAIR\talpha\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
    "PAIR\tbeta\tscript=passed\tchromium=failed\tfirefox=passed\twebkit=-\t4s/4s\tDIFFERS: failed",
    "PAIR\tgamma\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
    "PAIR\tdelta\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
    "PAIR\tepsilon\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
  ].join("\n");

  const currTsv = [
    "PAIR\talpha\tscript=passed\tchromium=failed\tfirefox=passed\twebkit=-\t4s/4s\tDIFFERS: flake 1",
    "PAIR\tbeta\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
    "PAIR\tgamma\tscript=passed\tchromium=passed\tfirefox=timedOut\twebkit=-\t4s/4s\tDIFFERS: flake 3",
    "PAIR\tdelta\tscript=FAILED\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tDIFFERS: flake 4",
    "PAIR\tepsilon\tscript=passed\tchromium=passed\tfirefox=passed\twebkit=-\t4s/4s\tequal",
  ].join("\n");

  test("flags every check whose verdict changed when neither spec, script, nor src/ changed", () => {
    const result = diffVerdicts(parseCompareTable(prevTsv), parseCompareTable(currTsv), [
      "README.md",
      "browser-checks/unrelated.pw.ts",
      "scripts/check-unrelated.ts",
    ]);

    expect(result.srcChanged).toBe(false);
    expect(result.comparedCount).toBe(15);
    expect(result.changedVerdictCount).toBe(4);
    expect(result.flakes.map((f) => [f.id, f.previousVerdict, f.currentVerdict])).toEqual([
      ["alpha [chromium]", "passed", "failed"],
      ["beta [chromium]", "failed", "passed"],
      ["delta [script]", "passed", "failed"],
      ["gamma [firefox]", "passed", "timedOut"],
    ]);
  });

  test("excludes checks whose spec or script changed between the two heads (including on-demand specs)", () => {
    const result = diffVerdicts(parseCompareTable(prevTsv), parseCompareTable(currTsv), [
      "browser-checks/alpha.pw.ts",
      "browser-checks/on-demand/beta.pw.ts",
      "scripts/check-gamma.ts",
    ]);

    expect(result.srcChanged).toBe(false);
    expect(result.excludedBySpecCount).toBe(2);
    expect(result.excludedByScriptCount).toBe(1);
    expect(result.flakes.map((f) => f.id)).toEqual(["delta [script]"]);
  });

  test("excludes all checks when any file under src/ changed between the two heads", () => {
    const result = diffVerdicts(parseCompareTable(prevTsv), parseCompareTable(currTsv), [
      "src/components/tooltip/index.ts",
    ]);

    expect(result.srcChanged).toBe(true);
    expect(result.changedVerdictCount).toBe(4);
    expect(result.excludedBySrcCount).toBe(4);
    expect(result.flakes).toEqual([]);
  });

  test("works with Playwright JSON fixture reports across two runs", () => {
    const prevJson = {
      suites: [
        {
          title: "text-field-notch.pw.ts",
          file: "text-field-notch.pw.ts",
          specs: [
            {
              title: "measures notch width",
              file: "text-field-notch.pw.ts",
              tests: [{ projectName: "chromium", status: "expected", results: [{ status: "passed" }] }],
            },
          ],
        },
      ],
    };
    const currJson = {
      suites: [
        {
          title: "text-field-notch.pw.ts",
          file: "text-field-notch.pw.ts",
          specs: [
            {
              title: "measures notch width",
              file: "text-field-notch.pw.ts",
              tests: [
                {
                  projectName: "chromium",
                  status: "unexpected",
                  results: [{ status: "failed", error: { message: "notch width mismatch" } }],
                },
              ],
            },
          ],
        },
      ],
    };

    const result = diffVerdicts(parsePlaywrightJson(prevJson), parsePlaywrightJson(currJson), []);
    expect(result.flakes).toHaveLength(1);
    expect(result.flakes[0]).toMatchObject({
      name: "measures notch width",
      project: "chromium",
      previousVerdict: "passed",
      currentVerdict: "failed",
      specPath: "browser-checks/text-field-notch.pw.ts",
      scriptPath: "scripts/check-text-field-notch.ts",
    });
  });

  test("selects the immediate previous completed non-cancelled run of the same workflow and event", () => {
    const runs: WorkflowRunSummary[] = [
      { id: 105, status: "completed", conclusion: "success", event: "schedule", head_sha: "555", created_at: "2026-12-20T03:17:00Z", html_url: "u/105" },
      { id: 104, status: "completed", conclusion: "cancelled", event: "schedule", head_sha: "444", created_at: "2026-12-19T03:17:00Z", html_url: "u/104" },
      { id: 103, status: "completed", conclusion: "success", event: "push", head_sha: "333", created_at: "2026-12-19T02:00:00Z", html_url: "u/103" },
      { id: 102, status: "completed", conclusion: "failure", event: "schedule", head_sha: "222", created_at: "2026-12-18T03:17:00Z", html_url: "u/102" },
      { id: 101, status: "completed", conclusion: "success", event: "schedule", head_sha: "111", created_at: "2026-12-17T03:17:00Z", html_url: "u/101" },
    ];

    const prev = selectPreviousRun(runs, runs[0]!, { matchEvent: true });
    expect(prev?.id).toBe(102);
  });
});

describe("flake-tracker outputs", () => {
  test("renders job summary table and updates one rolling flaky issue without duplicating entries", () => {
    const prev: CheckRecord[] = [
      {
        id: "alpha [chromium]",
        name: "alpha",
        project: "chromium",
        specPath: "browser-checks/alpha.pw.ts",
        scriptPath: "scripts/check-alpha.ts",
        verdict: "passed",
      },
      {
        id: "beta [firefox]",
        name: "beta",
        project: "firefox",
        specPath: "browser-checks/beta.pw.ts",
        scriptPath: "scripts/check-beta.ts",
        verdict: "passed",
      },
    ];
    const currRun1: CheckRecord[] = [
      { ...prev[0]!, verdict: "failed", detail: "timeout waiting for frame" },
      { ...prev[1]!, verdict: "passed" },
    ];
    const diff1 = diffVerdicts(prev, currRun1, []);

    const summary = formatJobSummary(diff1, BASE_META);
    expect(summary).toContain("## Flake tracker");
    expect(summary).toContain("| Check | Project | Previous | Current | Spec | Script | Detail |");
    expect(summary).toContain("| alpha | chromium | passed | failed | `browser-checks/alpha.pw.ts` | `scripts/check-alpha.ts` | timeout waiting for frame |");

    const history1 = mergeFlakeHistory([], diff1.flakes, BASE_META);
    const issueBody1 = formatFlakeIssueBody(history1, diff1, BASE_META);
    expect(issueBody1).toContain("<!-- flake-tracker:rolling -->");
    expect(issueBody1).toContain("| alpha | chromium | 1 | `passed -> failed` |");

    // Second run: alpha flips back (count -> 2), beta flips for first time (count -> 1).
    const currRun2: CheckRecord[] = [
      { ...prev[0]!, verdict: "passed" },
      { ...prev[1]!, verdict: "failed", detail: "focus lost" },
    ];
    const meta2: RunComparisonMeta = {
      ...BASE_META,
      currentRunId: 2003,
      currentRunUrl: "https://github.com/floor/material/actions/runs/2003",
      previousRunId: 2002,
      previousRunUrl: "https://github.com/floor/material/actions/runs/2002",
      comparedAt: "2026-12-21T04:15:00Z",
    };
    const diff2 = diffVerdicts(currRun1, currRun2, []);
    const parsedHistory = parseFlakeIssueHistory(issueBody1);
    const history2 = mergeFlakeHistory(parsedHistory, diff2.flakes, meta2);
    const issueBody2 = formatFlakeIssueBody(history2, diff2, meta2);

    expect(history2).toHaveLength(2);
    expect(history2[0]).toMatchObject({ id: "alpha [chromium]", occurrences: 2, lastTransition: "failed -> passed" });
    expect(history2[1]).toMatchObject({ id: "beta [firefox]", occurrences: 1, lastTransition: "passed -> failed" });
    expect(issueBody2).toContain("| alpha | chromium | 2 | `failed -> passed` |");
    expect(issueBody2).toContain("| beta | firefox | 1 | `passed -> failed` |");
    // Public repo rule: issue body contains only check/run data, no internal handles.
    expect(issueBody2).not.toMatch(/\b(operator-\d+|orchestrator)\b/i);
  });

  test("workflow listens to CI and Script against spec completions with issues: write", () => {
    const workflow = readFileSync(WORKFLOW_PATH, "utf8");
    expect(workflow).toContain("workflow_run:");
    expect(workflow).toContain('"CI"');
    expect(workflow).toContain('"Script against spec"');
    expect(workflow).toContain("issues: write");
    expect(workflow).toContain("scripts/flake-tracker.ts");
  });
});
