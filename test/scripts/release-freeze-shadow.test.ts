import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditGeneratedReplay, type GeneratedReplay } from "../../scripts/release/generated-replay";
import { inspectFrozenRelease, sealRelease, type ReleaseFreezeInput } from "../../scripts/release/freeze-shadow";

const matrixPath = "conformance/matrix/text-field.json";
const rowId = "text-field/active-indicator-colour/filled/disabled";
const release: ReleaseFreezeInput = {
  repositoryId: 31100067,
  sourcePrs: [2178],
  stableAnchor: { tag: "v3.22.0", sha: "0db108ff194763f10cecb91f2892779e990bc12f" },
  version: "3.22.1",
  channel: "latest",
  baseRef: "main",
  headRef: "release/3.22.1",
  base: "0db108ff194763f10cecb91f2892779e990bc12f",
  head: "efd979dead3dec9949489728a7cbfad35ee022cd",
  title: "chore(release): 3.22.1",
  body: "Prepared the patch.\n\nSize: 1,157,482 B packed (+1,528 B since v3.22.0).\n",
  generated: {
    inputTree: "0010119b1f74646668b493dc54972c133358e348",
    tree: "d82b9b6402ba86c8bc959b9d22172d6dcef862bc",
    paths: [matrixPath],
  },
};

const { repositoryId, baseRef, headRef, base, head, title, body } = release;
// Both cancelled 3.22.1 runs used the same head. The IDs and timings come from
// the #2088 Actions history. The edited body below represents the metadata drift.
const activeRun = { id: 51405942977, attempt: 1, pr: 2088, base, head };
const observation = { repositoryId, pr: 2088, baseRef, headRef, base, head, title, body, run: activeRun };

describe("shadow release freeze", () => {
  test("the #2088 metadata edit keeps the original CI attempt and proposes the sealed fields", () => {
    const sealed = sealRelease(release);
    const observed = { ...observation, title: "chore(release): changed title", body: body.replace("1,157,482", "1,158,000") };
    expect(inspectFrozenRelease(sealed, observed)).toEqual({
      decision: "repair-metadata",
      changedIdentity: [],
      run: activeRun,
      repair: { title, body },
    });
    expect(inspectFrozenRelease(sealed, observation)).toEqual({
      decision: "matches", changedIdentity: [], run: activeRun, repair: {},
    });
  });

  test("a changed base, target, or head proposes a new candidate before a metadata repair", () => {
    const sealed = sealRelease(release);
    for (const [field, value] of [
      ["base", "6581bcf5e76f93e16b207f4c269b609417502a2a"],
      ["baseRef", "next"],
      ["head", "6a5e1bc6c86cd60809de773442d159cf0712c816"],
    ] as const) {
      expect(inspectFrozenRelease(sealed, { ...observation, [field]: value, body: "Changed body" })).toEqual({
        decision: "replace-candidate", changedIdentity: [field], run: null, repair: {},
      });
    }
  });

  test("the same head on a different PR cannot supply the running attempt", () => {
    const sealed = sealRelease(release);
    expect(inspectFrozenRelease(sealed, { ...observation, run: { ...activeRun, pr: 2205 } }).run).toBeNull();
    expect(inspectFrozenRelease(sealed, { ...observation, run: { ...activeRun, base: head } }).run).toBeNull();
  });

  test("seals only paths allowed by receiving-tree generation", () => {
    expect(() => sealRelease({
      ...release, generated: { ...release.generated, paths: [matrixPath, "src/index.ts"] },
    })).toThrow("Path outside receiving-tree generation: src/index.ts");
    expect(sealRelease({
      ...release, generated: {
        ...release.generated, paths: [matrixPath, "conformance/reference.json", "conformance/matrix/index.json"],
      },
    }).release.generated.paths).toEqual(["conformance/matrix/index.json", matrixPath, "conformance/reference.json"]);
  });

  test("a sealed document exposes the original size line and rejects a modified body", () => {
    const sealed = sealRelease(release);
    expect(sealed.sizeLine).toBe("Size: 1,157,482 B packed (+1,528 B since v3.22.0).");
    expect(() => inspectFrozenRelease({ ...sealed, release: { ...sealed.release, body: "Edited" } }, observation))
      .toThrow("Seal digest");
  });
});

function treeFixture(cwd: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const writeMatrix = (value: string, provenance: string) => {
    writeFileSync(join(cwd, matrixPath), JSON.stringify({
      component: { id: "text-field", properties: [{ id: rowId, material: { value } }] },
      provenance: { buildInputHash: provenance },
    }) + "\n");
    git("add", "--", matrixPath);
    return git("write-tree");
  };
  git("init", "-q");
  mkdirSync(join(cwd, "conformance/matrix"), { recursive: true });
  const input = writeMatrix("OnSurface", "receiving-ingredients");
  const generated = writeMatrix("OnSurface", "generated-ingredients");
  git("-c", "user.name=Replay fixture", "-c", "user.email=replay@example.test", "commit", "-qm", "sealed candidate");
  const actualHead = git("rev-parse", "HEAD");
  const sealed = sealRelease({
    ...release, base: actualHead, head: actualHead,
    generated: { inputTree: input, tree: generated, paths: [matrixPath] },
  });
  const repeatable: GeneratedReplay = {
    base: actualHead, head: actualHead,
    first: { inputTree: input, tree: generated, paths: [matrixPath], measuredChanges: [] },
    second: { inputTree: generated, tree: generated, paths: [], measuredChanges: [] },
  };
  return { sealed, repeatable, writeMatrix, git };
}

function withTrees(fn: (fixture: ReturnType<typeof treeFixture>, cwd: string) => void) {
  const cwd = mkdtempSync(join(tmpdir(), "mtrl-freeze-shadow-"));
  try {
    fn(treeFixture(cwd), cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe("shadow replay of receiving-tree generation", () => {
  test("the #2183 receipt shape proves an allowlisted first pass and an empty replay", () => {
    withTrees(({ sealed, repeatable, git }, cwd) => {
      const before = git("status", "--porcelain");
      expect(auditGeneratedReplay(cwd, sealed, repeatable)).toEqual({ status: "repeatable", problems: [] });
      expect(git("status", "--porcelain")).toBe(before);
    });
  });

  test("refuses an altered measured row even when the replay reports no measurement changes", () => {
    withTrees(({ sealed, repeatable, writeMatrix }, cwd) => {
      const changed = writeMatrix("Primary", "generated-ingredients");
      const verdict = auditGeneratedReplay(cwd, sealed, {
        ...repeatable, second: { ...repeatable.second, tree: changed, paths: [matrixPath] },
      });
      expect(verdict.status).toBe("refused");
      expect(verdict.problems).toContain(`Replay changed measured row ${rowId}`);
    });
  });

  test("a provenance-only replay still has to be empty", () => {
    withTrees(({ sealed, repeatable, writeMatrix }, cwd) => {
      const changed = writeMatrix("OnSurface", "unexpected-new-provenance");
      const verdict = auditGeneratedReplay(cwd, sealed, {
        ...repeatable, second: { ...repeatable.second, tree: changed, paths: [matrixPath] },
      });
      expect(verdict).toEqual({ status: "refused", problems: [`Replay changed ${matrixPath}`] });
    });
  });

  test("refuses a replay that produces a different Git tree with no file diff", () => {
    withTrees(({ sealed, repeatable, git }, cwd) => {
      const makeTree = (input: string) => execFileSync("git", ["mktree", "-z"], {
        cwd, input, encoding: "utf8",
      }).trim();
      const empty = makeTree("");
      const previous = git("ls-tree", "-z", repeatable.first.tree);
      const tree = makeTree(previous + `040000 tree ${empty}\tempty\0`);
      expect(git("diff", "--name-only", repeatable.first.tree, tree)).toBe("");
      expect(auditGeneratedReplay(cwd, sealed, {
        ...repeatable, second: { ...repeatable.second, tree },
      })).toEqual({ status: "refused", problems: ["Replay produced a different Git tree"] });
    });
  });

  test("a generated pin must be a regular non-executable blob in both trees", () => {
    withTrees(({ sealed, repeatable, git }, cwd) => {
      const pin = "scripts/fixtures/sass-config-baseline.json";
      const put = (mode: string, value: string) => {
        const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd, input: value, encoding: "utf8" }).trim();
        git("update-index", "--add", "--cacheinfo", `${mode},${blob},${pin}`);
        return git("write-tree");
      };
      const inputTree = put("100644", "{}\n");
      for (const [mode, value, status] of [
        ["100644", "[]\n", "repeatable"],
        ["100755", "{}\n", "refused"],
        ["120000", "missing.json", "refused"],
      ] as const) {
        const tree = put(mode, value);
        const artifact = sealRelease({ ...sealed.release, generated: { inputTree, tree, paths: [pin] } });
        const outcome = auditGeneratedReplay(cwd, artifact, {
          ...repeatable,
          first: { inputTree, tree, paths: [pin], measuredChanges: [] },
          second: { inputTree: tree, tree, paths: [], measuredChanges: [] },
        });
        expect(outcome.status).toBe(status);
        if (status === "refused") expect(outcome.problems.join(" ")).toContain("regular 100644 blob");
      }
    });
  });

  test("rejects undeclared files in a receiving pass, even when the second pass is empty", () => {
    withTrees(({ sealed, repeatable, git }, cwd) => {
      writeFileSync(join(cwd, "source.ts"), "export const changed = true;\n");
      git("add", "--", "source.ts");
      const tree = git("write-tree");
      const verdict = auditGeneratedReplay(cwd, sealed, {
        ...repeatable,
        first: { ...repeatable.first, tree, paths: [matrixPath, "source.ts"] },
        second: { ...repeatable.second, inputTree: tree, tree },
      });
      expect(verdict.status).toBe("refused");
      expect(verdict.problems).toContain("First pass changed undeclared path source.ts");
    });
  });
});

test("the sealed receiving tree can carry a reviewed measurement change with an empty replay", () => {
  withTrees(({ repeatable, writeMatrix }, cwd) => {
    const generated = writeMatrix("Primary", "reviewed-ingredients");
    const sealed = sealRelease({
      ...release, base: repeatable.base, head: repeatable.head,
      generated: { inputTree: repeatable.first.inputTree, tree: generated, paths: [matrixPath] },
    });
    const verdict = auditGeneratedReplay(cwd, sealed, {
      base: repeatable.base, head: repeatable.head,
      first: {
        ...repeatable.first, tree: generated,
        measuredChanges: [{ id: rowId, before: { value: "OnSurface" }, after: { value: "Primary" } }],
      },
      second: { ...repeatable.second, inputTree: generated, tree: generated },
    });
    expect(verdict).toEqual({ status: "repeatable", problems: [] });
  });
});

test("rejects a replay from a different candidate and a replay rooted before generation", () => {
  withTrees(({ sealed, repeatable }, cwd) => {
    const verdict = auditGeneratedReplay(cwd, sealed, {
      ...repeatable, head: release.head,
      second: { ...repeatable.second, inputTree: repeatable.first.inputTree, paths: [matrixPath] },
    });
    expect(verdict.status).toBe("refused");
    expect(verdict.problems).toContain("Replay base or head differs from the sealed candidate");
    expect(verdict.problems).toContain("Replay did not start from the first output tree");
  });
});
