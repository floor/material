import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  canWaiveCombinedStylesheetPins,
  evaluateOutsidePayloadDrift,
  outsidePinNoticeContext,
} from "../../scripts/stylesheet-pins";

const tempDirs: string[] = [];
const writeEvent = (payload: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), "outside-pins-"));
  tempDirs.push(dir);
  const path = join(dir, "event.json");
  writeFileSync(path, typeof payload === "string" ? payload : JSON.stringify(payload));
  return path;
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const outsideNextEvent = (overrides: Record<string, unknown> = {}) => ({
  number: 2459,
  pull_request: {
    number: 2459,
    user: { login: "volkan-creator", type: "User" },
    base: { ref: "next", sha: "106b88a801a6fba8ecc5d7d13b08e35c92cf611e", repo: { full_name: "floor/material" } },
    head: { sha: "e5addb4a26cbd5954eb5ec3e16116a1a30f72a59", repo: { full_name: "volkan-creator/material" } },
    ...overrides,
  },
});

describe("outsidePinNoticeContext", () => {
  test("recognizes a proven outside pull request targeting next", async () => {
    const path = writeEvent(outsideNextEvent());
    const ctx = await outsidePinNoticeContext({
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: path,
      GITHUB_REPOSITORY: "floor/material",
    });
    expect(ctx).toEqual({
      outside: true,
      number: 2459,
      baseSha: "106b88a801a6fba8ecc5d7d13b08e35c92cf611e",
    });
  });

  test("refuses outside pull requests targeting main or release branches", async () => {
    for (const ref of ["main", "release/3.23.18"]) {
      const path = writeEvent(outsideNextEvent({
        base: { ref, sha: "e89695edfc711b52a5d38087f6d9aa10664592e1", repo: { full_name: "floor/material" } },
      }));
      const ctx = await outsidePinNoticeContext({
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_EVENT_PATH: path,
        GITHUB_REPOSITORY: "floor/material",
      });
      expect(ctx.outside).toBe(false);
    }
  });

  test("refuses team, same-repo, bot, non-pull_request, missing or malformed events", async () => {
    const cases: Array<Record<string, string | undefined>> = [
      { GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: writeEvent(outsideNextEvent()) },
      { GITHUB_EVENT_NAME: "pull_request" },
      { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: writeEvent("{not json") },
      {
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_EVENT_PATH: writeEvent(outsideNextEvent({
          user: { login: "floor", type: "User" },
          head: { sha: "a".repeat(40), repo: { full_name: "floor/material" } },
        })),
      },
      {
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_EVENT_PATH: writeEvent(outsideNextEvent({
          head: { sha: "a".repeat(40), repo: { full_name: "floor/material" } },
        })),
      },
      {
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_EVENT_PATH: writeEvent(outsideNextEvent({
          user: { login: "dependabot[bot]", type: "Bot" },
        })),
      },
    ];
    for (const env of cases) {
      const ctx = await outsidePinNoticeContext({ ...env, GITHUB_REPOSITORY: "floor/material" });
      expect(ctx.outside).toBe(false);
    }
  });
});

describe("evaluateOutsidePayloadDrift", () => {
  test("waives ~ hash drift when every drifted JS module maps to a changed src/ TS file", () => {
    const res = evaluateOutsidePayloadDrift(
      [
        "~ components/icon-button/api.js: 80f7c46c",
        "~ components/icon-button/config.js: 1d11ab28",
      ],
      [
        "src/components/icon-button/api.ts",
        "src/components/icon-button/config.ts",
        "test/elements/icon-button-normalize.test.ts",
      ],
    );
    expect(res).toEqual({ waived: true, unexplained: [] });
  });

  test("refuses ~ hash drift on a JS module whose src/ file did not change", () => {
    const res = evaluateOutsidePayloadDrift(
      [
        "~ components/icon-button/api.js: 80f7c46c",
        "~ components/button/api.js: deadbeef",
      ],
      ["src/components/icon-button/api.ts"],
    );
    expect(res.waived).toBe(false);
    expect(res.unexplained).toEqual(["~ components/button/api.js: deadbeef"]);
  });

  test("refuses added (+) or removed (-) default payloads even when src/ changed", () => {
    const added = evaluateOutsidePayloadDrift(
      ["+ components/icon-button/new.js: deadbeef"],
      ["src/components/icon-button/new.ts"],
    );
    expect(added.waived).toBe(false);
    expect(added.unexplained).toEqual(["+ components/icon-button/new.js: deadbeef"]);

    const removed = evaluateOutsidePayloadDrift(
      ["- components/icon-button/api.js"],
      ["src/components/icon-button/api.ts"],
    );
    expect(removed.waived).toBe(false);
    expect(removed.unexplained).toEqual(["- components/icon-button/api.js"]);
  });

  test("refuses CSS drift when no .scss file changed", () => {
    const res = evaluateOutsidePayloadDrift(
      ["~ styles/icon-button.css: deadbeef"],
      ["src/components/icon-button/api.ts"],
    );
    expect(res.waived).toBe(false);
    expect(res.unexplained).toEqual(["~ styles/icon-button.css: deadbeef"]);
  });

  test("allows component stylesheet drift only for the changed component, and refuses shared/unknown partials (simple rule)", () => {
    const own = evaluateOutsidePayloadDrift(
      [
        "~ styles/icon-button.css: aaaa",
        "~ styles/icon-button.js: bbbb",
        "~ elements/css/icon-button.css: cccc",
        "~ elements/css/icon-button.js: dddd",
      ],
      ["src/styles/components/_icon-button.scss"],
    );
    expect(own).toEqual({ waived: true, unexplained: [] });

    const unrelated = evaluateOutsidePayloadDrift(
      ["~ styles/button.css: aaaa"],
      ["src/styles/components/_icon-button.scss"],
    );
    expect(unrelated.waived).toBe(false);
    expect(unrelated.unexplained).toEqual(["~ styles/button.css: aaaa"]);

    const shared = evaluateOutsidePayloadDrift(
      ["~ styles/button.css: aaaa", "~ elements/css/icon-button.css: bbbb"],
      ["src/styles/abstracts/_tokens.scss"],
    );
    expect(shared.waived).toBe(false);
    expect(shared.unexplained).toEqual(["~ styles/button.css: aaaa", "~ elements/css/icon-button.css: bbbb"]);

    const unused = evaluateOutsidePayloadDrift(
      ["~ styles/button.css: aaaa"],
      ["src/styles/unused-dummy.scss"],
    );
    expect(unused.waived).toBe(false);
  });

  test("allows ssr bundle drift only when src/ssr/ changed, and fails closed when changedFiles is empty or null", () => {
    expect(evaluateOutsidePayloadDrift(["~ ssr/index.js: aaaa"], ["src/ssr/render.ts"]).waived).toBe(true);
    expect(evaluateOutsidePayloadDrift(["~ ssr/index.js: aaaa"], ["src/components/icon-button/api.ts"]).waived).toBe(false);
    expect(evaluateOutsidePayloadDrift(["~ components/icon-button/api.js: aaaa"], null).waived).toBe(false);
    expect(evaluateOutsidePayloadDrift(["~ components/icon-button/api.js: aaaa"], []).waived).toBe(false);
  });
});

describe("canWaiveCombinedStylesheetPins", () => {
  test("waives combined pins only for proven outside PR into next that modifies a single-component stylesheet", () => {
    expect(canWaiveCombinedStylesheetPins({ outside: true, number: 2459, baseSha: "a".repeat(40) }, ["src/styles/components/_icon-button.scss"])).toBe(true);
    expect(canWaiveCombinedStylesheetPins({ outside: true, number: 2459, baseSha: "a".repeat(40) }, ["src/styles/unused-dummy.scss"])).toBe(false);
    expect(canWaiveCombinedStylesheetPins({ outside: true, number: 2459, baseSha: "a".repeat(40) }, ["src/components/icon-button/api.ts"])).toBe(false);
    expect(canWaiveCombinedStylesheetPins({ outside: false }, ["src/styles/components/_icon-button.scss"])).toBe(false);
    expect(canWaiveCombinedStylesheetPins({ outside: true, number: 2459, baseSha: "a".repeat(40) }, null)).toBe(false);
  });
});
