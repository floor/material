// test/scripts/changelog-fragments.test.ts
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  assemble,
  changelogJson,
  SECTION_ORDER,
  lintChanges,
  fragmentEntry,
  fragmentFromPullRequestTitle,
  derivedPullRequestFragments,
  MAX_ENTRY_LENGTH,
  parseFragment,
  parseNameStatus,
  pullRequestNoteReport,
  renderSection,
  type Change,
  type Fragment,
} from "../../scripts/changelog-fragments";

const fragment = (path: string, section: Fragment["section"], text: string, migration?: string): Fragment => ({
  path,
  section,
  text,
  ...(migration === undefined ? {} : { migration }),
});

const stderrOf = (result: ReturnType<typeof Bun.spawnSync>): string => {
  if (result.stderr === undefined) throw new Error("expected stderr from changelog:check");
  return result.stderr.toString();
};

const CHANGELOG = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "## [3.14.1] - 2026-11-13",
  "",
  "Summary sentence.",
  "",
  "### Fixed",
  "",
  "- **Older fix.** Body.",
  "",
  "[Unreleased]: https://github.com/floor/material/compare/v3.14.1...HEAD",
  "[3.14.1]: https://github.com/floor/material/compare/v3.14.0...v3.14.1",
  "[3.14.0]: https://github.com/floor/material/compare/v3.13.1...v3.14.0",
  "",
].join("\n");

describe("a fragment", () => {
  test("reads a section, an optional migration and one paragraph", () => {
    const parsed = parseFragment(".changes/fix.md", [
      "Section: Fixed",
      "Migration: Replace the old call.",
      "",
      "**A fix.** It does the thing.",
    ].join("\n"));
    expect(parsed).toEqual({
      path: ".changes/fix.md",
      section: "Fixed",
      text: "**A fix.** It does the thing.",
      migration: "Replace the old call.",
    });
  });

  test("rejects what the assembler cannot render predictably", () => {
    const cases: [string, RegExp][] = [
      ["**No header.** Body.", /expected "Section:"/],
      ["Section: Fixed", /the bullet text is empty/],
      ["Section: Unknown\n\nBody.", /Section must be one of Added, Changed, Deprecated, Removed, Fixed, Security/],
      ["Section: Fixed\nMigration: \n\nBody.", /Migration is empty/],
      ["Section: Fixed\n\n- a list already", /starts with a list marker/],
      ["Section: Fixed\n\nOne.\n\nTwo.", /one paragraph per fragment/],
      ["Why: Fixed\n\nBody.", /expected "Section:"/],
    ];
    for (const [source, message] of cases) expect(() => parseFragment(".changes/x.md", source)).toThrow(message);
  });
});

describe("the public fragment format", () => {
  const entry = (text: string, section: Fragment["section"] = "Fixed") =>
    fragmentEntry(fragment(".changes/button.md", section, text));

  test("extracts the component, user-facing summary and reference", () => {
    expect(entry("**Button**: The focus ring stays visible. (#123)")).toEqual({
      type: "Fixed", component: "Button", summary: "The focus ring stays visible.", pr: 123,
    });
  });

  test("checks the component, reference and rendered length", () => {
    const prefix = "**Button**: ";
    const suffix = " (#123)";
    const summary = "x".repeat(MAX_ENTRY_LENGTH - 2 - prefix.length - suffix.length);
    expect(entry(prefix + summary + suffix).summary).toBe(summary);
    expect(() => entry(prefix + summary + "x" + suffix)).toThrow(/exceeds 160/);
    expect(() => entry("**Unknown**: Corrected the focus ring. (#123)")).toThrow(/known component/);
    expect(entry("**Themes**: Every theme exposes the surface tint role. (#1108)", "Added").component).toBe("Themes");
    expect(entry("**Shapes**: Add `shapeClip` and `polygonClip` CSS `shape()` clip-path helpers. (#1999)", "Added").component).toBe("Shapes");
    expect(() => entry("**Palette**: Every theme exposes the surface tint role. (#1108)", "Added")).toThrow(/known component/);
    expect(() => entry("**Button**: Corrected the focus ring.")).toThrow(/issue number/);
    expect(() => entry("**Button**: Corrected\nthe focus ring. (#123)")).toThrow(/one line/);
    expect(() => entry("**Button**: Removed the old option. (#123)", "Removed")).toThrow(/replacement/);
    expect(entry("**Button**: Removed the old option. Use `variant` instead. (#123)", "Removed").pr).toBe(123);
  });
});

describe("the assembled section", () => {
  test("sorts by section order, then by filename, whatever the input order", () => {
    const a = fragment(".changes/b-changed.md", "Changed", "Second.");
    const b = fragment(".changes/a-fixed.md", "Fixed", "Third.", "Do the thing.");
    const c = fragment(".changes/c-added.md", "Added", "First.");
    const forward = renderSection([a, b, c]);
    const backward = renderSection([c, b, a]);
    expect(forward).toBe(backward);
    expect(forward).toBe([
      "### Added",
      "",
      "- First.",
      "",
      "### Changed",
      "",
      "- Second.",
      "",
      "### Fixed",
      "",
      "- Third. Migration: Do the thing.",
    ].join("\n"));
    expect(SECTION_ORDER).toEqual(["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"]);
  });

  test("keeps a multi-line bullet inside one list item", () => {
    expect(renderSection([fragment(".changes/x.md", "Fixed", "One line,\nand its continuation.")]))
      .toBe("### Fixed\n\n- One line,\n  and its continuation.");
  });

  test("inserts the dated section after Unreleased and moves the comparison links", () => {
    const { changelog, section } = assemble(CHANGELOG, [
      fragment(".changes/a.md", "Fixed", "**A fix.** Body."),
      fragment(".changes/b.md", "Added", "**An addition.** Body."),
    ], "3.14.2", "2026-11-16");
    expect(section).toBe([
      "### Added",
      "",
      "- **An addition.** Body.",
      "",
      "### Fixed",
      "",
      "- **A fix.** Body.",
    ].join("\n"));
    const lines = changelog.split("\n");
    expect(lines.slice(lines.indexOf("## [Unreleased]"), lines.indexOf("## [Unreleased]") + 10)).toEqual([
      "## [Unreleased]",
      "",
      "## [3.14.2] - 2026-11-16",
      "",
      "### Added",
      "",
      "- **An addition.** Body.",
      "",
      "### Fixed",
      "",
    ]);
    expect(changelog).toContain("[Unreleased]: https://github.com/floor/material/compare/v3.14.2...HEAD");
    expect(changelog).toContain("[3.14.2]: https://github.com/floor/material/compare/v3.14.1...v3.14.2");
    expect(changelog).toContain("[3.14.1]: https://github.com/floor/material/compare/v3.14.0...v3.14.1");
  });

  test("refuses an empty set, a duplicate version and a malformed date", () => {
    expect(() => assemble(CHANGELOG, [], "3.14.2", "2026-11-16")).toThrow(/no fragments/);
    expect(() => assemble(CHANGELOG, [fragment(".changes/a.md", "Fixed", "x")], "3.14.1", "2026-11-16")).toThrow(/already has a section/);
    expect(() => assemble(CHANGELOG, [fragment(".changes/a.md", "Fixed", "x")], "3.14.2", "16/11/2026")).toThrow(/not a date/);
  });

  test("reproduces today's 3.14.1 section", async () => {
    const current = "# Changelog\n\n## [Unreleased]\n\n" + await Bun.file("changelog/3.14.md").text();
    const lines = current.split("\n");
    const start = lines.indexOf("## [3.14.1] - 2026-11-13");
    expect(start).toBeGreaterThan(-1);
    const end = lines.findIndex((line, index) => index > start && line.startsWith("## ["));
    const released = lines.slice(start, end === -1 ? undefined : end).join("\n");
    const fixed = released.slice(released.indexOf("### Fixed"), released.indexOf("### Size")).trimEnd();
    const bullet = fixed.split("\n").find(line => line.startsWith("- "))!;
    const text = bullet.slice(2);
    expect(renderSection([fragment(".changes/busy-button.md", "Fixed", text)])).toBe(fixed);

    // The same fragment assembles into the heading the file already carries,
    // above today's Size section (which a release author writes by hand).
    const without = lines.slice(0, start).concat(lines.slice(end)).join("\n");
    const { changelog } = assemble(without, [fragment(".changes/busy-button.md", "Fixed", text)], "3.14.1", "2026-11-13");
    expect(changelog).toContain(`## [3.14.1] - 2026-11-13\n\n### Fixed\n\n${bullet}`);
  });
});

describe("the generated changelog index", () => {
  test("stable release preparation indexes the same sections and entries in Markdown order", () => {
    const fragments = [
      fragment(".changes/z.md", "Added", "**Menu**: Items have a ripple. (#123)"),
      fragment(".changes/b.md", "Fixed", "**Switch**: Focus stays visible. (#125)"),
      fragment(".changes/a.md", "Fixed", "**Button**: The label fits. (#124)"),
    ];
    const { changelog, json } = assemble(CHANGELOG, fragments, "3.17.3", "2026-12-06");
    expect(json).toBe(changelogJson(changelog, "3.17.3"));
    expect(JSON.parse(json!)).toEqual({
      version: "3.17.3",
      date: "2026-12-06",
      entries: [
        { type: "Added", component: "Menu", summary: "Items have a ripple.", pr: 123 },
        { type: "Fixed", component: "Button", summary: "The label fits.", pr: 124 },
        { type: "Fixed", component: "Switch", summary: "Focus stays visible.", pr: 125 },
      ],
    });
    expect(assemble(CHANGELOG, fragments, "3.17.3-next.0", "2026-12-06").json).toBeUndefined();
  });

  test("a fragment whose exact entry already appears in an earlier dated section is skipped", () => {
    const shipped = fragment(".changes/shipped.md", "Fixed", "**Carousel**: Wheel turns settle on the next slide. (#1648)");
    const fresh = fragment(".changes/fresh.md", "Fixed", "**Button**: The pressed layer stays aligned. (#123)");
    const first = assemble(CHANGELOG, [shipped], "3.17.3", "2026-12-06");
    expect(first.skipped).toEqual([]);
    const second = assemble(first.changelog, [shipped, fresh], "3.17.4", "2026-12-07");
    expect(second.skipped).toEqual([".changes/shipped.md"]);
    expect(second.section).toContain("**Button**: The pressed layer stays aligned. (#123)");
    expect(second.section).not.toContain("Wheel turns settle on the next slide");
    expect(second.changelog.split("Wheel turns settle on the next slide. (#1648)").length - 1).toBe(1);
    expect(JSON.parse(second.json!).entries).toEqual([
      { type: "Fixed", component: "Button", summary: "The pressed layer stays aligned.", pr: 123 },
    ]);
    // Same number, different bullet: still new.
    const different = fragment(".changes/different.md", "Fixed", "**Carousel**: Wheel turns keep momentum. (#1648)");
    expect(assemble(first.changelog, [different], "3.17.5", "2026-12-08").skipped).toEqual([]);
    // All duplicates: nothing new to assemble.
    expect(() => assemble(first.changelog, [shipped], "3.17.6", "2026-12-09")).toThrow(/no new fragments to assemble/);
    // An entry only in the Unreleased section is not released and still assembles.
    const unreleased = CHANGELOG.replace("## [3.14.1] - 2026-11-13", "- **Button**: An unreleased bullet. (#124)\n\n## [3.14.1] - 2026-11-13");
    const repeat = fragment(".changes/u.md", "Fixed", "**Button**: An unreleased bullet. (#124)");
    expect(assemble(unreleased, [repeat], "3.17.3", "2026-12-06").skipped).toEqual([]);
  });

  test("an undated version heading is not a released section and does not skip a fragment", () => {
    const undated = CHANGELOG.replace("## [3.14.1] - 2026-11-13", "## [3.14.1]");
    const older = fragment(".changes/older.md", "Fixed", "**Older fix.** Body.");
    const result = assemble(undated, [older], "3.16.0", "2026-12-06");
    expect(result.skipped).toEqual([]);
    expect(result.section).toContain("- **Older fix.** Body.");
  });

  test("a multiline bullet matches only when the whole rendered entry matches", () => {
    const shipped = fragment(".changes/shipped.md", "Fixed", "**Button**: First line.\nSame continuation. (#123)");
    const different = fragment(".changes/different.md", "Fixed", "**Button**: First line.\nOther continuation. (#124)");
    const first = assemble(CHANGELOG, [shipped], "3.16.0", "2026-12-01");
    expect(first.skipped).toEqual([]);
    expect(first.section).toContain("- **Button**: First line.\n  Same continuation. (#123)");
    const next = assemble(first.changelog, [shipped, different], "3.16.1", "2026-12-02");
    expect(next.skipped).toEqual([".changes/shipped.md"]);
    expect(next.section).toContain("- **Button**: First line.\n  Other continuation. (#124)");
    expect(next.section).not.toContain("Same continuation");
    const firstLineOnly = fragment(".changes/first.md", "Fixed", "**Button**: First line.");
    expect(assemble(first.changelog, [firstLineOnly], "3.16.2", "2026-12-03").skipped).toEqual([]);
  });

  test("reports the exact legacy fragment that must be migrated before a stable release", () => {
    const legacy = [fragment(".changes/legacy.md", "Fixed", "**Old.** A change.")];
    expect(() => assemble(CHANGELOG, legacy, "3.17.3", "2026-12-06")).toThrow(".changes/legacy.md");
  });

  test("the committed index is reproducible and all three condensed releases follow the format", async () => {
    const changelog = await Bun.file("CHANGELOG.md").text();
    const version = JSON.parse(await Bun.file("changelog.json").text()).version;
    expect(changelogJson(changelog, version)).toBe(await Bun.file("changelog.json").text());
    for (const recent of ["3.17.0", "3.17.1", "3.17.2"]) {
      expect(JSON.parse(changelogJson(changelog, recent)).entries.length).toBeGreaterThan(0);
    }
  });
});

describe("the pull request rules", () => {
  const change = (status: string, path: string): Change => ({ status, path });
  const rules = (branch: string, changes: Change[], fragments = new Map<string, string>()): string[] =>
    lintChanges({ branch, changes, fragments });

  test("a src/ change without a note file is no longer an error by itself", () => {
    expect(rules("feat/x", [change("M", "src/components/button/button.ts")])).toEqual([]);
    expect(rules("feat/x", [
      change("M", "src/components/button/button.ts"),
      change("A", ".changes/button.md"),
    ], new Map([[".changes/button.md", "Section: Fixed\n\n**Button**: The pressed layer stays aligned. (#123)"]]))).toEqual([]);
  });

  test("only a release branch edits CHANGELOG.md", () => {
    expect(rules("feat/x", [change("M", "CHANGELOG.md")])).toEqual([
      "CHANGELOG.md: a pull request adds .changes/<slug>.md instead; only release/* branches edit CHANGELOG.md",
    ]);
    expect(rules("release/3.14.2", [change("M", "CHANGELOG.md"), change("D", ".changes/a.md")])).toEqual([]);
  });

  test("the changelog migration branch may edit only the history without a release branch", () => {
    expect(rules("docs/changelog-style", [change("M", "CHANGELOG.md")])).toEqual([]);
    expect(rules("docs/changelog-style", [change("D", ".changes/a.md")])).toHaveLength(1);
    expect(rules("docs/changelog-style-copy", [change("M", "CHANGELOG.md")])).toHaveLength(1);
  });

  test("an edited fragment is parsed, not only an added one", () => {
    expect(rules("fix/x", [change("M", ".changes/a.md")], new Map([[".changes/a.md", "No header."]])))
      .toEqual(['.changes/a.md: expected "Section:" or "Migration:" on line 1, got "No header."']);
    expect(rules("fix/x", [change("M", ".changes/a.md")], new Map([[".changes/a.md", "Section: Fixed\n\n**Button**: The pressed layer stays aligned. (#123)"]]))).toEqual([]);
  });

  test("a rename is read by both of its paths", () => {
    expect(parseNameStatus("A\0.changes/a.md\0R100\0src/old.ts\0src/new.ts\0")).toEqual([
      { status: "A", path: ".changes/a.md" },
      { status: "R100", from: "src/old.ts", path: "src/new.ts" },
    ]);
    // A move out of src/ is still a source change, now without a note error by itself.
    expect(rules("fix/x", [{ status: "R100", from: "src/old.ts", path: "docs/old.ts" }])).toEqual([]);
    // A move onto CHANGELOG.md is still a direct changelog edit.
    expect(rules("fix/x", [{ status: "R100", from: "notes.md", path: "CHANGELOG.md" }]))
      .toEqual(["CHANGELOG.md: a pull request adds .changes/<slug>.md instead; only release/* branches edit CHANGELOG.md"]);
    // A fragment moved away is a fragment removed.
    expect(rules("fix/x", [{ status: "R100", from: ".changes/a.md", path: "docs/a.md" }]))
      .toEqual([".changes/a.md: fragments are deleted by the release assembler, not by a pull request"]);
    expect(rules("release/3.14.2", [{ status: "R100", from: ".changes/a.md", path: "docs/a.md" }])).toEqual([]);
  });

  test("a non-ASCII path is read as itself, not as a quoted name", () => {
    // The line form writes `"src/\303\251.ts"`, which has no src/ prefix; the
    // NUL form writes the name as it is.
    expect(parseNameStatus("M\0src/é.ts\0")).toEqual([{ status: "M", path: "src/é.ts" }]);
    expect(rules("fix/x", parseNameStatus("M\0src/é.ts\0"))).toEqual([]);
  });

  test("a release pull request may add a fragment too", () => {
    expect(rules("release/3.14.2", [change("A", ".changes/last-fix.md")],
      new Map([[".changes/last-fix.md", "Section: Fixed\n\n**Button**: The pressed layer stays aligned. (#123)"]]))).toEqual([]);
  });

  test("a fragment is added and valid, never deleted, by an ordinary pull request", () => {
    expect(rules("fix/x", [change("D", ".changes/a.md")]))
      .toEqual([".changes/a.md: fragments are deleted by the release assembler, not by a pull request"]);
    expect(rules("fix/x", [change("A", ".changes/bad.md")], new Map([[".changes/bad.md", "No header."]])))
      .toEqual(['.changes/bad.md: expected "Section:" or "Migration:" on line 1, got "No header."']);
  });
});

describe("a main release import into next", () => {
  const preview = assemble(CHANGELOG, [fragment("preview.md", "Changed", "Preview.")], "3.15.0-next.1", "2026-11-16").changelog;
  const older = assemble(CHANGELOG, [fragment("fix.md", "Fixed", "Stable fix.")], "3.14.2", "2026-11-17").changelog;
  const stable = assemble(older, [fragment("newest.md", "Fixed", "Next stable fix.")], "3.14.3", "2026-11-18").changelog;
  const section = stable.slice(stable.indexOf("## [3.14.2]"), stable.indexOf("## [3.14.1]"));
  const newerSection = stable.slice(stable.indexOf("## [3.14.3]"), stable.indexOf("## [3.14.2]"));
  const link = stable.split("\n").find(line => line.startsWith("[3.14.2]: "))!;
  const newerLink = stable.split("\n").find(line => line.startsWith("[3.14.3]: "))!;
  const imported = preview.replace("## [3.14.1]", section + "## [3.14.1]")
    .replace("[3.14.1]:", link + "\n[3.14.1]:");

  type FixtureFiles = Record<string, string | null>;

  function fixture(run: (repo: {
    commit: (label: string, files: Record<string, string | null>, parents: string[]) => string;
    check: (head: string, baseRef?: string, body?: string, changelogBase?: string) => ReturnType<typeof Bun.spawnSync>;
    base: string;
    main: string;
    common: string;
  }) => void, trees?: { common?: FixtureFiles; base?: FixtureFiles; main?: FixtureFiles }) {
    const cwd = mkdtempSync(join(tmpdir(), "material-changelog-"));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const commit = (label: string, files: Record<string, string | null>, parents: string[]) => {
      if (parents[0]) git("read-tree", "--reset", "-u", parents[0]);
      for (const [path, content] of Object.entries(files)) {
        if (content === null) {
          git("rm", "-f", "--", path);
        } else {
          mkdirSync(dirname(join(cwd, path)), { recursive: true });
          writeFileSync(join(cwd, path), content);
        }
      }
      git("add", "--all");
      return git("commit-tree", git("write-tree"), ...parents.flatMap(parent => ["-p", parent]), "-m", label);
    };
    try {
      git("init", "--quiet");
      const common = commit("shared history", trees?.common ?? {
        "CHANGELOG.md": CHANGELOG,
        "src/measured.ts": "old",
        "src/clean.ts": "before\nkeep a\nkeep b\nkeep c\nkeep d\nafter\n",
        "src/unchanged.ts": "unchanged",
      }, []);
      const base = commit("preview", trees?.base ?? {
        "CHANGELOG.md": preview,
        ".changes/preview.md": "Section: Changed\n\nKeep me.",
        "src/clean.ts": "next\nkeep a\nkeep b\nkeep c\nkeep d\nafter\n",
      }, [common]);
      const main = commit("stable release", trees?.main ?? {
        "CHANGELOG.md": stable,
        "src/measured.ts": "released",
        "src/clean.ts": "before\nkeep a\nkeep b\nkeep c\nkeep d\nmain\n",
      }, [common]);
      // The import may point to a release older than today's tip of main.
      git("update-ref", "refs/remotes/origin/main", commit("later main", { "later.txt": "later" }, [main]));
      const check = (head: string, baseRef = "next", body = "", changelogBase = base) => Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        { cwd, env: { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "chore/main-sync", CHANGELOG_BASE: changelogBase, CHANGELOG_BASE_REF: baseRef, CHANGELOG_HEAD: head, CHANGELOG_PR_BODY: body } },
      );
      run({ commit, check, base, main, common });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  const resolved = { "CHANGELOG.md": imported, "src/measured.ts": "released" };

  test("allows the exact stable section, link and main source change on a two-parent merge into next", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", resolved, [base, main]);
      expect(check(head).stdout.toString()).toContain("verified main merge into next");
      expect(check(head).exitCode).toBe(0);
      expect(check(head, "main").exitCode).toBe(1);
    });
  });

  test("a main import whose first parent is behind the pull request base is still rejected", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", resolved, [base, main]);
      const later = commit("later next", { "later-next.txt": "later" }, [base]);
      const result = check(head, "next", "", later);
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("the PR tip must be a two-parent merge with the PR base as its first parent");
    });
  });

  test.each([
    ["invented section", imported.replace("[3.14.2]", "[3.14.9]")],
    ["edited stable section", imported.replace("Stable fix.", "Stable fix in this PR.")],
    ["edited stable link", imported.replace(link, link.replace("compare/", "releases/"))],
    ["existing preview prose", imported.replace("Preview.", "Edited preview.")],
    ["existing preview link", imported.replace("[Unreleased]:", "[Upcoming]:")],
  ])("rejects %s", (_reason, changelog) => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("sync", { ...resolved, "CHANGELOG.md": changelog }, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("may only add exact stable release sections and links");
    });
  });

  test.each([
    ["section above next.1", imported.replace(section, "").replace("## [3.15.0-next.1]", section + "## [3.15.0-next.1]")],
    ["section below the previous stable release", imported.replace(section, "").replace("[Unreleased]:", section + "[Unreleased]:")],
    ["link above next.1", imported.replace(link + "\n", "").replace("[3.15.0-next.1]:", link + "\n[3.15.0-next.1]:")],
    ["link below the previous stable release", imported.replace(link + "\n", "").replace("[3.14.0]:", link + "\n[3.14.0]:")],
  ])("rejects a released %s outside its canonical position", (_block, changelog) => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("sync", { ...resolved, "CHANGELOG.md": changelog }, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("may only add exact stable release sections and links");
    });
  });

  test("accepts two stable releases together in descending version order", () => {
    fixture(({ commit, check, base, main }) => {
      const valid = imported.replace(section, newerSection + section).replace(link, newerLink + "\n" + link);
      expect(check(commit("ordered import", { ...resolved, "CHANGELOG.md": valid }, [base, main])).exitCode).toBe(0);
      const advanced = valid.replace("v3.15.0-next.1...HEAD", "v3.14.3...HEAD");
      expect(check(commit("advance to newest import", { ...resolved, "CHANGELOG.md": advanced }, [base, main])).exitCode).toBe(0);
      const oldComparison = advanced.replace("v3.14.3...HEAD", "v3.14.2...HEAD");
      expect(check(commit("advance to older import", { ...resolved, "CHANGELOG.md": oldComparison }, [base, main])).exitCode).toBe(1);
      const reversed = valid.replace(newerSection + section, section + newerSection);
      expect(check(commit("reversed import", { ...resolved, "CHANGELOG.md": reversed }, [base, main])).exitCode).toBe(1);
    });
  });

  // Reduced from ec408e767 (next), 6d7b1d19d (main) and the original
  // 6d0090852 resolution. The headings, comparison links and two consumed
  // fragment bodies are copied verbatim; this fixture needs no checkout refs.
  const before3172 = [
    "# Changelog", "", "## [Unreleased]", "", "## [3.17.1] - 2026-12-05", "",
    "### Fixed", "", "- An earlier fix.", "",
    "[Unreleased]: https://github.com/floor/material/compare/v3.17.1...HEAD",
    "[3.17.1]: https://github.com/floor/material/compare/v3.17.0...v3.17.1", "",
  ].join("\n");
  const progress3172 = "**Progress indicator.** An adopted bar paints as soon as its first positive width is measured, including at 1 px and 0.5 px. Later resizes still use the existing debounce.";
  const dialog3172 = "**Time picker.** A closed dialog time picker takes no space in the page before or after upgrade, including when rendered on the server. Inline pickers still reserve space for their content.";
  const after3172 = before3172
    .replace("## [3.17.1]", `## [3.17.2] - 2026-12-05\n\n### Fixed\n\n- ${progress3172}\n- ${dialog3172}\n\n## [3.17.1]`)
    .replace("v3.17.1...HEAD", "v3.17.2...HEAD")
    .replace("[3.17.1]:", "[3.17.2]: https://github.com/floor/material/compare/v3.17.1...v3.17.2\n[3.17.1]:");
  const progressPath = ".changes/progress-first-narrow-width.md";
  const dialogPath = ".changes/timepicker-closed-box.md";
  const neverShipped = ".changes/unpublished.md";
  const stillOnMain = ".changes/still-on-main.md";
  const onNextOnly = ".changes/next-only.md";
  const release3172 = {
    common: {
      "CHANGELOG.md": before3172,
      [progressPath]: `Section: Fixed\n\n${progress3172}\n`,
      [dialogPath]: `Section: Fixed\n\n${dialog3172}\n`,
      [neverShipped]: "Section: Fixed\n\nRemoved on main without a release entry.\n",
      [stillOnMain]: "Section: Fixed\n\nStill pending on both branches.\n",
    },
    base: {
      [onNextOnly]: `Section: Fixed\n\n${dialog3172}\n`,
      ".changes/unreleased-on-next.md": "Section: Fixed\n\n**Button**: unreleased next-only fix (#999)\n",
    },
    main: { "CHANGELOG.md": after3172, [progressPath]: null, [dialogPath]: null, [neverShipped]: null },
  };
  const unreleasedOnNext = ".changes/unreleased-on-next.md";
  const sync3172 = { "CHANGELOG.md": after3172, [progressPath]: null, [dialogPath]: null };

  test("accepts the 3.17.2 sync with its Unreleased move and consumed fragments", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("3.17.2 sync", sync3172, [base, main]));
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
    }, release3172);
  });

  test("rejects a hand-added line alongside the 3.17.2 import", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("edited 3.17.2 sync", {
        ...sync3172,
        "CHANGELOG.md": after3172.replace(progress3172, progress3172 + "\n- Hand-added line."),
      }, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("may only add exact stable release sections and links");
    }, release3172);
  });

  test("accepts deleting a cherry-picked next-only fragment whose exact entry shipped in the imported release (#1942)", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("3.17.2 sync with cherry-picked fragment", { ...sync3172, [onNextOnly]: null }, [base, main]));
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
    }, release3172);
  });

  test.each([neverShipped, stillOnMain, unreleasedOnNext])("rejects deleting %s in the 3.17.2 sync", path => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("unproved fragment deletion", { ...sync3172, [path]: null }, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain(`${path}: fragments are deleted by the release assembler`);
    }, release3172);
  });

  test("does not discard next's edit to a fragment that main consumed", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("drop next-only wording", sync3172, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain(`${progressPath}: fragments are deleted by the release assembler`);
    }, {
      ...release3172,
      base: { ...release3172.base, [progressPath]: `Section: Fixed\n\n${progress3172} A change on next.\n` },
    });
  });

  test("rejects an Unreleased compare base other than the newest imported version", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("wrong compare base", {
        ...sync3172, "CHANGELOG.md": after3172.replace("v3.17.2...HEAD", "v3.17.3...HEAD"),
      }, [base, main]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("may only add exact stable release sections and links");
    }, release3172);
  });

  test("a changed blob at a main-touched path needs a fragment or a named resolution", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", { ...resolved, "src/measured.ts": "hand resolution" }, [base, main]);
      const unexplained = check(head);
      expect(unexplained.exitCode).toBe(1);
      expect(unexplained.stderr.toString()).toContain("Merge-resolution: src/measured.ts");
      expect(check(head, "next", "Merge-resolution: src/measured.ts").exitCode).toBe(0);
      const fragmentHead = commit("sync with fragment", {
        ...resolved,
        "src/measured.ts": "hand resolution",
        ".changes/manual.md": "Section: Fixed\n\n**Button**: The pressed layer stays aligned. (#123)",
      }, [base, main]);
      expect(check(fragmentHead).exitCode).toBe(0);
    });
  });

  test("rejects a merge-resolution line for an unchanged path", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("sync", resolved, [base, main]), "next", "Merge-resolution: src/unchanged.ts");
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("does not name a hand-resolved source path");
    });
  });

  test("exempts a clean automatic merge whose blob differs from both parents", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", { ...resolved, "src/clean.ts": "next\nkeep a\nkeep b\nkeep c\nkeep d\nmain\n" }, [base, main]);
      expect(check(head).exitCode).toBe(0);
      const mismatched = check(head, "next", "Merge-resolution: src/clean.ts");
      expect(mismatched.exitCode).toBe(1);
      expect(mismatched.stderr.toString()).toContain("does not name a hand-resolved source path");
    });
  });

  test("warns and stays green for an unrelated source path without a fragment or title", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("sync", { ...resolved, "src/unrelated.ts": "new" }, [base, main]));
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      expect(result.stdout.toString()).toContain("warning: src/ change has no .changes/ note and no pull request title");
    });
  });

  test.each([1, 3, 4])("rejects a release import with %i parents", count => {
    fixture(({ commit, check, base, main, common }) => {
      const parents = [base];
      if (count > 1) parents.push(main);
      while (parents.length < count) parents.push(commit(`side ${parents.length}`, {}, [common]));
      const result = check(commit("lookalike", resolved, parents));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("the PR tip must be a two-parent merge");
    });
  });

  test("checks the whole PR when the tip is a non-merge commit after an otherwise valid sync", () => {
    fixture(({ commit, check, base, main }) => {
      const merge = commit("sync", resolved, [base, main]);
      const result = check(commit("follow-up", { "after.txt": "later" }, [merge]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("the PR tip must be a two-parent merge");
    });
  });

  test("rejects a second parent outside origin/main history", () => {
    fixture(({ commit, check, base, common }) => {
      const stranger = commit("outside main", { "CHANGELOG.md": stable }, [common]);
      const result = check(commit("lookalike", resolved, [base, stranger]));
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("the second parent must be an ancestor of origin/main");
    });
  });

  test("rejects a main merge into next whose package.json version drops below main's", () => {
    fixture(({ commit, check, base, main }) => {
      const regressed = commit(
        "regressed sync",
        { ...resolved, "package.json": JSON.stringify({ name: "material", version: "3.20.0" }) },
        [base, main],
      );
      const result = check(regressed);
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain("below main's 3.20.1");
    }, {
      main: {
        "CHANGELOG.md": stable,
        "src/measured.ts": "released",
        "package.json": JSON.stringify({ name: "material", version: "3.20.1" }),
      },
    });
  });
});


describe("the changelog note derived from a conventional pull request title", () => {
  test("maps title kinds and scopes to the changelog component and section", () => {
    expect(fragmentFromPullRequestTitle("fix(menu): the menu reopens from the keyboard", 2467))
      .toEqual({ path: ".changes/pull-request-2467.md", section: "Fixed", text: "**Menu**: the menu reopens from the keyboard (#2467)" });
    expect(fragmentFromPullRequestTitle("feat(button): add a pressed layer", 10).section).toBe("Added");
    expect(fragmentFromPullRequestTitle("perf(menu): open faster", 11).section).toBe("Changed");
    expect(fragmentFromPullRequestTitle("refactor(list): split the row", 12).section).toBe("Changed");
    expect(fragmentFromPullRequestTitle("security(dialog): clamp the scrim", 13).section).toBe("Security");
    expect(fragmentFromPullRequestTitle("fix(button-group): normalize invalid values", 14).text)
      .toBe("**Button group**: normalize invalid values (#14)");
    expect(fragmentFromPullRequestTitle("fix(drawer): keep the label", 15).text).toBe("**Navigation drawer**: keep the label (#15)");
    expect(fragmentFromPullRequestTitle("fix(datepicker): keep the month", 16).text).toBe("**Date picker**: keep the month (#16)");
    expect(fragmentFromPullRequestTitle("fix(fab-menu): clear the label", 17).text).toBe("**FAB menu**: clear the label (#17)");
    expect(fragmentFromPullRequestTitle("feat(components): share the shell", 18).text).toBe("**Components**: share the shell (#18)");
  });

  test("derives the component from changed src/ paths when the scope is elements or no component", () => {
    expect(fragmentFromPullRequestTitle("fix(elements): keep the pressed layer", 24, ["src/components/button/button.ts"]).text)
      .toBe("**Button**: keep the pressed layer (#24)");
    expect(fragmentFromPullRequestTitle("fix(elements): share the shell", 25, ["src/elements/button.ts", "src/elements/menu.ts"]).text)
      .toBe("**Components**: share the shell (#25)");
    expect(fragmentFromPullRequestTitle("fix(elements): share the shell", 26, ["src/elements/define.ts"]).text)
      .toBe("**Components**: share the shell (#26)");
    expect(() => fragmentFromPullRequestTitle("fix(unknown): change", 30)).toThrow(/not a component/);
  });

  test("a breaking title is Changed", () => {
    expect(fragmentFromPullRequestTitle("feat(button)!: remove the legacy size", 20).section).toBe("Changed");
    expect(fragmentFromPullRequestTitle("fix(menu)!: drop the old option", 21).section).toBe("Changed");
  });

  test("a conventional revert title is Changed, and a GitHub Revert title is not conventional", () => {
    expect(fragmentFromPullRequestTitle("revert(button): undo the pressed layer", 22)).toMatchObject({
      section: "Changed", text: "**Button**: undo the pressed layer (#22)",
    });
    expect(() => fragmentFromPullRequestTitle('Revert "fix(button): undo the pressed layer"', 23)).toThrow(/not conventional/);
  });

  test("refuses an unknown type and enforces the 160-character bullet limit", () => {
    expect(() => fragmentFromPullRequestTitle("wip(menu): change", 30)).toThrow(/no changelog section/);
    expect(() => fragmentFromPullRequestTitle("constructor(menu): x", 32)).toThrow(/no changelog section/);
    const prefix = "**Menu**: ";
    const suffix = " (#31)";
    const exact = "x".repeat(MAX_ENTRY_LENGTH - 2 - prefix.length - suffix.length);
    expect(fragmentEntry(fragmentFromPullRequestTitle(`fix(menu): ${exact}`, 31))).toMatchObject({ type: "Fixed", component: "Menu", pr: 31 });
    expect(() => fragmentFromPullRequestTitle(`fix(menu): ${exact}x`, 31)).toThrow(/160/);
  });

  test("with a note file the title is not checked, and without one a bad or absent title warns and stays green", async () => {
    const baseChangelog = [
      "# Changelog", "", "## [Unreleased]", "", "## [3.23.18] - 2026-12-29", "", "### Fixed", "",
      "- **Components**: An earlier fix. (#1)", "",
      "[Unreleased]: https://github.com/floor/material/compare/v3.23.18...HEAD",
      "[3.23.18]: https://github.com/floor/material/compare/v3.23.17...v3.23.18", "",
    ].join("\n");
    const cwd = mkdtempSync(join(tmpdir(), "material-title-warn-"));
    const script = resolve(import.meta.dir, "../../scripts/changelog-fragments.ts");
    const envBase = { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env: envBase, stdout: "pipe", stderr: "pipe" });
      if (result.exitCode !== 0) throw new Error(`git ${args[0]}: ${result.stderr}`);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "-b", "main");
      writeFileSync(join(cwd, "CHANGELOG.md"), baseChangelog);
      mkdirSync(join(cwd, "src/components/button"), { recursive: true });
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = true;\n");
      git("add", "--all"); git("commit", "-m", "base");
      const base = git("rev-parse", "HEAD");
      git("checkout", "-b", "fix/button");
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = false;\n");
      git("add", "--all"); git("commit", "-m", "change");
      const head = git("rev-parse", "HEAD");
      const check = (extra: Record<string, string> = {}) =>
        Bun.spawnSync([process.execPath, script, "check"], { cwd, env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/button", CHANGELOG_BASE: base, CHANGELOG_BASE_REF: "main", CHANGELOG_HEAD: head, ...extra }, stdout: "pipe", stderr: "pipe" });
      const noTitle = check({ CHANGELOG_PR_TITLE: "", CHANGELOG_PR_NUMBER: "77" });
      expect(noTitle.exitCode, noTitle.stderr.toString()).toBe(0);
      expect(noTitle.stdout.toString()).toContain("warning: src/ change has no .changes/ note and no pull request title");
      const badTitle = check({ CHANGELOG_PR_TITLE: "Update the button", CHANGELOG_PR_NUMBER: "77" });
      expect(badTitle.exitCode, badTitle.stderr.toString()).toBe(0);
      expect(badTitle.stdout.toString()).toContain("warning: cannot derive the note from the pull request title");
      const goodTitle = check({ CHANGELOG_PR_TITLE: "fix(elements): keep the pressed layer", CHANGELOG_PR_NUMBER: "77" });
      expect(goodTitle.exitCode, goodTitle.stderr.toString()).toBe(0);
      expect(goodTitle.stdout.toString()).toContain("Section: Fixed\n\n**Button**: keep the pressed layer (#77)");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/button.md"), "Section: Added\n\n**Button**: keep the pressed layer (#77)\n");
      git("add", "--all"); git("commit", "-m", "add note");
      const withNote = check({ CHANGELOG_HEAD: git("rev-parse", "HEAD"), CHANGELOG_PR_TITLE: "fix(button): keep the pressed layer", CHANGELOG_PR_NUMBER: "77" });
      expect(withNote.exitCode, withNote.stderr.toString()).toBe(0);
      expect(withNote.stdout.toString()).toContain("the note file wins");
      const noteBadTitle = check({ CHANGELOG_HEAD: git("rev-parse", "HEAD"), CHANGELOG_PR_TITLE: "not a conventional title", CHANGELOG_PR_NUMBER: "77" });
      expect(noteBadTitle.exitCode, noteBadTitle.stderr.toString()).toBe(0);
      writeFileSync(join(cwd, ".changes/button.md"), "No header\n");
      git("add", "--all"); git("commit", "-m", "break note");
      const malformed = check({ CHANGELOG_HEAD: git("rev-parse", "HEAD"), CHANGELOG_PR_TITLE: "fix(button): x", CHANGELOG_PR_NUMBER: "77" });
      expect(malformed.exitCode).toBe(1);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe("release assembly derives notes from first-parent pull requests", () => {
  const baseChangelog = [
    "# Changelog", "", "## [Unreleased]", "", "## [3.23.18] - 2026-12-29", "", "### Fixed", "",
    "- **Components**: An earlier fix. (#1)", "",
    "[Unreleased]: https://github.com/floor/material/compare/v3.23.18...HEAD",
    "[3.23.18]: https://github.com/floor/material/compare/v3.23.17...v3.23.18", "",
  ].join("\n");
  const script = resolve(import.meta.dir, "../../scripts/changelog-fragments.ts");
  const runIn = (cwd: string, args: string[]) => {
    const env = { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
    const result = Bun.spawnSync(args, { cwd, env, stdout: "pipe", stderr: "pipe" });
    return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
  };
  const repo = async (body: (r: { cwd: string; git: (...args: string[]) => string }) => void | Promise<void>) => {
    const cwd = mkdtempSync(join(tmpdir(), "material-title-assembly-"));
    const git = (...args: string[]) => {
      const result = runIn(cwd, ["git", ...args]);
      if (result.code !== 0) throw new Error(`git ${args[0]}: ${result.stderr}`);
      return result.stdout.trim();
    };
    try {
      git("init", "--quiet", "-b", "main");
      writeFileSync(join(cwd, "CHANGELOG.md"), baseChangelog);
      mkdirSync(join(cwd, "src/components/button"), { recursive: true });
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = true;\n");
      git("add", "--all"); git("commit", "-m", "base"); git("tag", "v3.23.18");
      await body({ cwd, git });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  };
  const mergeFeature = (git: (...args: string[]) => string, title: string, change = "export const old = false;\n") => {
    git("checkout", "-b", `feature-${Math.random().toString(36).slice(2, 7)}`, "main");
    writeFileSync(join(git("rev-parse", "--show-toplevel"), "src/components/button/button.ts"), change);
    git("add", "--all"); git("commit", "-m", title);
    const branch = git("rev-parse", "--abbrev-ref", "HEAD");
    git("checkout", "main");
    git("merge", "--no-ff", branch, "-m", `Merge pull request #500 from fork/${branch}`, "-m", title);
  };

  test("assemble and json include a note derived from a merged first-parent title, and skip shipped numbers and branch merges", async () => {
    await repo(async ({ cwd, git }) => {
      // A side-branch merge inside a feature branch is not first-parent and is ignored.
      git("checkout", "-b", "work", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 1;\n");
      git("add", "--all"); git("commit", "-m", "work");
      git("checkout", "-b", "feature", "main");
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = false;\n");
      git("add", "--all"); git("commit", "-m", "fix(button): keep the pressed layer");
      git("merge", "--no-ff", "work", "-m", "Merge branch work");
      git("checkout", "main");
      git("merge", "--no-ff", "feature", "-m", "Merge pull request #500 from fork/feature", "-m", "fix(button): keep the pressed layer");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("### Fixed\n\n- **Button**: keep the pressed layer (#500)");
      expect(changelog).not.toContain("#501");
      const json = runIn(cwd, [process.execPath, script, "json", "3.23.19"]);
      expect(json.code, json.stderr).toBe(0);
      const index = JSON.parse(await Bun.file(join(cwd, "changelog.json")).text()) as { entries: Array<{ component: string; pr: number }> };
      expect(index.entries).toContainEqual(expect.objectContaining({ component: "Button", pr: 500 }));
    });
  });

  test("a forward merge is skipped and a note number already in CHANGELOG.md is not repeated; a note file overrides the title", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "forward-merge/v3.23.18", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 2;\n");
      git("add", "--all"); git("commit", "-m", "forward");
      git("checkout", "main");
      git("merge", "--no-ff", "forward-merge/v3.23.18", "-m", "Merge pull request #600 from floor/forward-merge/v3.23.18", "-m", "chore(release): forward-merge v3.23.18 into next");
      // #1 is already named in the released 3.23.18 section.
      git("checkout", "-b", "shipped", "main");
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 3;\n");
      git("add", "--all"); git("commit", "-m", "fix(menu): shipped in a patch");
      git("checkout", "main");
      git("merge", "--no-ff", "shipped", "-m", "Merge pull request #1 from fork/shipped", "-m", "fix(menu): shipped in a patch");
      // A note file lets a branch with an unreadable title pass.
      git("checkout", "-b", "override", "main");
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 4;\n");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/override.md"), "Section: Fixed\n\n**Menu**: override note (#603)\n");
      git("add", "--all"); git("commit", "-m", "change with note");
      git("checkout", "main");
      git("merge", "--no-ff", "override", "-m", "Merge pull request #603 from fork/override", "-m", "not conventional");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).not.toContain("#600");
      expect(changelog).not.toContain("shipped in a patch (#1)");
      expect(changelog).toContain("- **Menu**: override note (#603)");
    });
  });

  test("assembly stops and names a pull request whose note cannot be derived, and a merge commit whose pull request cannot be read", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "feature", "main");
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = false;\n");
      git("add", "--all"); git("commit", "-m", "update");
      git("checkout", "main");
      git("merge", "--no-ff", "feature", "-m", "Merge pull request #501 from fork/feature", "-m", "Update the button title");
      const badTitle = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(badTitle.code).toBe(1);
      expect(badTitle.stderr).toContain("pull request #501");
    });
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "feature", "main");
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const old = false;\n");
      git("add", "--all"); git("commit", "-m", "update");
      git("checkout", "main");
      git("merge", "--no-ff", "feature", "-m", "Merge branch feature");
      const unreadable = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(unreadable.code).toBe(1);
      expect(unreadable.stderr).toContain("has no readable pull request");
      expect(unreadable.stderr).toContain("merge commit");
    });
  });

  test("a note file added later gives an underivable pull request its note, once", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "underivable", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 5;\n");
      git("add", "--all"); git("commit", "-m", "Update the menu");
      git("checkout", "main");
      git("merge", "--no-ff", "underivable", "-m", "Merge pull request #700 from fork/underivable", "-m", "Update the menu");
      git("checkout", "-b", "later-note", "main");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/menu-later.md"), "Section: Fixed\n\n**Menu**: the late note (#700)\n");
      git("add", "--all"); git("commit", "-m", "add the later note");
      git("checkout", "main");
      git("merge", "--no-ff", "later-note", "-m", "Merge pull request #701 from fork/later-note", "-m", "add the later note");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("### Fixed\n\n- **Menu**: the late note (#700)");
      expect(changelog.match(/#700/g)?.length).toBe(1);
    });
  });

  test("a note file added later overrides a derivable title and gives one entry", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "derivable", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 6;\n");
      git("add", "--all"); git("commit", "-m", "fix(menu): derived text");
      git("checkout", "main");
      git("merge", "--no-ff", "derivable", "-m", "Merge pull request #702 from fork/derivable", "-m", "fix(menu): derived text");
      git("checkout", "-b", "later-note", "main");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/menu-later.md"), "Section: Added\n\n**Menu**: the later note text (#702)\n");
      git("add", "--all"); git("commit", "-m", "add the later note");
      git("checkout", "main");
      git("merge", "--no-ff", "later-note", "-m", "Merge pull request #703 from fork/later-note", "-m", "chore: add the later note");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("### Added\n\n- **Menu**: the later note text (#702)");
      expect(changelog).not.toContain("derived text");
      expect(changelog.match(/#702/g)?.length).toBe(1);
    });
  });

  test("an unreadable merge without a src/ change is skipped; with src/ it stops", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "docs", "main");
      mkdirSync(join(cwd, "docs"), { recursive: true });
      writeFileSync(join(cwd, "docs/note.md"), "docs\n");
      git("add", "--all"); git("commit", "-m", "docs");
      git("checkout", "main");
      git("merge", "--no-ff", "docs", "-m", "Merge branch docs");
      mergeFeature(git, "fix(button): keep the pressed layer");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("- **Button**: keep the pressed layer (#500)");
    });
  });

  test("a later note citing an issue the pull request closes covers an underivable title without double entry", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "issue-fix", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/menu.ts"), "export const m = 7;\n");
      git("add", "--all"); git("commit", "-m", "reopen menu focus\n\nFixes #901");
      git("checkout", "main");
      git("merge", "--no-ff", "issue-fix", "-m", "Merge pull request #710 from fork/issue-fix", "-m", "Update menu focus\n\nCloses #901");
      git("checkout", "-b", "later-issue-note", "main");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/menu-901.md"), "Section: Fixed\n\n**Menu**: reopening quickly keeps focus on the menu item (#901)\n");
      git("add", "--all"); git("commit", "-m", "chore: add changelog note for #901");
      git("checkout", "main");
      git("merge", "--no-ff", "later-issue-note", "-m", "Merge pull request #711 from fork/later-issue-note", "-m", "chore: add changelog note for #901");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("- **Menu**: reopening quickly keeps focus on the menu item (#901)");
      expect(changelog).not.toContain("#710");
      expect(changelog.match(/#901/g)?.length).toBe(1);
    });
  });

  test("a later note citing a closed issue covers a derivable title too, listing the change only once", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "issue-fix-2", "main");
      mkdirSync(join(cwd, "src/components/button"), { recursive: true });
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const b = 2;\n");
      git("add", "--all"); git("commit", "-m", "fix(button): keep focus\n\nFixes #902");
      git("checkout", "main");
      git("merge", "--no-ff", "issue-fix-2", "-m", "Merge pull request #712: fix(button): keep focus");
      git("checkout", "-b", "later-issue-note-2", "main");
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/button-902.md"), "Section: Fixed\n\n**Button**: focus stays on the button after label update (#902)\n");
      git("add", "--all"); git("commit", "-m", "chore: add changelog note for #902");
      git("checkout", "main");
      git("merge", "--no-ff", "later-issue-note-2", "-m", "Merge pull request #713: chore: add changelog note for #902");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("- **Button**: focus stays on the button after label update (#902)");
      expect(changelog).not.toContain("#712");
      expect(changelog.match(/#902/g)?.length).toBe(1);
    });
  });

  test("a verified main-into-next merge recorded with 'Merge pull request #N: title' skips imported src/ and retains unrelated src/", async () => {
    await repo(async ({ cwd, git }) => {
      // Branch next from main at v3.23.18.
      git("checkout", "-b", "next", "main");
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "material", version: "3.24.0" }, null, 2) + "\n");
      git("add", "package.json"); git("commit", "-m", "chore: bump next to 3.24.0");

      // Release a Solid fix on main as 3.23.19.
      git("checkout", "main");
      mkdirSync(join(cwd, "src/solid"), { recursive: true });
      writeFileSync(join(cwd, "src/solid/create.ts"), "export const solidFix = 1;\n");
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "material", version: "3.23.19" }, null, 2) + "\n");
      const baseChangelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      const releasedSection = "## [3.23.19] - 2026-12-29\n\n### Fixed\n\n- **Components**: Solid keeps labels (#610)\n\n";
      const mainChangelog = baseChangelog
        .replace("## [3.23.18]", `${releasedSection}## [3.23.18]`)
        .replace("[3.23.18]:", "[3.23.19]: https://github.com/floor/material/compare/v3.23.18...v3.23.19\n[3.23.18]:");
      writeFileSync(join(cwd, "CHANGELOG.md"), mainChangelog);
      git("add", "--all"); git("commit", "-m", "chore(release): 3.23.19");

      // Forward-merge main into next via a PR branch merged with colon-style subject (same shape as #2486).
      git("checkout", "-b", "forward-merge/v3.23.19", "next");
      git("merge", "--no-ff", "--no-commit", "-X", "ours", "main");
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "material", version: "3.24.0" }, null, 2) + "\n");
      writeFileSync(join(cwd, "CHANGELOG.md"), mainChangelog);
      git("add", "--all");
      git("commit", "-m", "chore(release): forward-merge v3.23.19 into next");
      git("checkout", "next");
      git("merge", "--no-ff", "forward-merge/v3.23.19", "-m", "Merge pull request #2486: chore(release): forward-merge v3.23.19 into next");

      const report = await pullRequestNoteReport(cwd, await Bun.file(join(cwd, "CHANGELOG.md")).text());
      expect(report.find(r => r.number === 2486)?.outcome).toBe("skipped");

      // Now a second colon-style main sync that ALSO sneaks in an unrelated src/ change retains it.
      git("checkout", "main");
      writeFileSync(join(cwd, "src/solid/create.ts"), "export const solidFix = 2;\n");
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "material", version: "3.23.20" }, null, 2) + "\n");
      const sec20 = "## [3.23.20] - 2026-12-30\n\n### Fixed\n\n- **Components**: Solid second fix (#611)\n\n";
      const mainChangelog20 = mainChangelog
        .replace("## [3.23.19]", `${sec20}## [3.23.19]`)
        .replace("[3.23.19]:", "[3.23.20]: https://github.com/floor/material/compare/v3.23.19...v3.23.20\n[3.23.19]:");
      writeFileSync(join(cwd, "CHANGELOG.md"), mainChangelog20);
      git("add", "--all"); git("commit", "-m", "chore(release): 3.23.20");

      git("checkout", "next");
      git("merge", "--no-ff", "--no-commit", "-X", "ours", "main");
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "material", version: "3.24.0" }, null, 2) + "\n");
      writeFileSync(join(cwd, "CHANGELOG.md"), mainChangelog20);
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const unrelated = true;\n");
      git("add", "--all");
      git("commit", "-m", "Merge pull request #2487: feat(button): add extra unrelated tweak");

      const report2 = await pullRequestNoteReport(cwd, await Bun.file(join(cwd, "CHANGELOG.md")).text());
      expect(report2.find(r => r.number === 2486)?.outcome).toBe("skipped");
      const r2487 = report2.find(r => r.number === 2487);
      expect(r2487?.outcome).toBe("derived");
      expect(r2487?.fragment?.text).toContain("**Button**: add extra unrelated tweak (#2487)");
    });
  });

  test("editing an unrelated existing note does not count as coverage for another pull request", async () => {
    await repo(async ({ cwd, git }) => {
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, ".changes/412.md"), "Section: Fixed\n\n**Menu**: original wording (#412)\n");
      git("add", "--all"); git("commit", "-m", "seed note for #412");

      git("checkout", "-b", "feat-414", "main");
      writeFileSync(join(cwd, "src/components/button/button.ts"), "export const icon = true;\n");
      writeFileSync(join(cwd, ".changes/412.md"), "Section: Fixed\n\n**Menu**: corrected wording (#412)\n");
      git("add", "--all"); git("commit", "-m", "feat(button): add an icon");
      git("checkout", "main");
      git("merge", "--no-ff", "feat-414", "-m", "Merge pull request #414: feat(button): add an icon");

      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      expect(changelog).toContain("- **Menu**: corrected wording (#412)");
      expect(changelog).toContain("- **Button**: add an icon (#414)");
    });
  });

  test("two merges closing the same issue without note files are not listed twice", async () => {
    await repo(async ({ cwd, git }) => {
      git("checkout", "-b", "first-903", "main");
      mkdirSync(join(cwd, "src/components/menu"), { recursive: true });
      writeFileSync(join(cwd, "src/components/menu/a.ts"), "export const a = 1;\n");
      git("add", "--all"); git("commit", "-m", "fix(menu): first attempt\n\nFixes #903");
      git("checkout", "main");
      git("merge", "--no-ff", "first-903", "-m", "Merge pull request #714: fix(menu): first attempt");
      git("checkout", "-b", "second-903", "main");
      writeFileSync(join(cwd, "src/components/menu/a.ts"), "export const a = 2;\n");
      git("add", "--all"); git("commit", "-m", "fix(menu): follow-up for same issue\n\nFixes #903");
      git("checkout", "main");
      git("merge", "--no-ff", "second-903", "-m", "Merge pull request #715: fix(menu): follow-up for same issue");
      const result = runIn(cwd, [process.execPath, script, "assemble", "3.23.19", "2026-12-29"]);
      expect(result.code, result.stderr).toBe(0);
      const changelog = await Bun.file(join(cwd, "CHANGELOG.md")).text();
      const bullets = changelog.split("\n").filter(line => line.startsWith("- **Menu**:"));
      expect(bullets.length).toBe(1);
    });
  });
});

describe("a pull request behind its base", () => {
  test("a test-only branch is not blamed for CHANGELOG.md and src/ that landed on the base after it branched", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-changelog-behind-"));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const commit = (label: string, files: Record<string, string>, parents: string[]) => {
      if (parents[0]) git("read-tree", "--reset", "-u", parents[0]);
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      }
      git("add", "--all");
      return git("commit-tree", git("write-tree"), ...parents.flatMap(parent => ["-p", parent]), "-m", label);
    };
    try {
      git("init", "--quiet");
      const branched = commit("shared history", {
        "CHANGELOG.md": CHANGELOG,
        "src/measured.ts": "old",
        "test/behind.test.ts": "old",
      }, []);
      const head = commit("one test file", { "test/behind.test.ts": "new" }, [branched]);
      const base = commit("later next", {
        "CHANGELOG.md": CHANGELOG.replace("Summary sentence.", "Later summary."),
        "src/measured.ts": "later",
      }, [branched]);
      const result = Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        {
          cwd,
          env: {
            ...env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: "test/behind",
            CHANGELOG_BASE: base,
            CHANGELOG_BASE_REF: "next",
            CHANGELOG_HEAD: head,
            CHANGELOG_PR_BODY: "",
          },
        },
      );
      expect(stderrOf(result)).not.toContain("only release/* branches edit CHANGELOG.md");
      expect(stderrOf(result)).not.toContain("a change under src/ needs one .changes/<slug>.md fragment");
      expect(result.stdout.toString()).toContain("no src/ change");
      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("a head that contains the base still rejects a CHANGELOG.md edit on a non-release branch", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-changelog-contained-"));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const commit = (label: string, files: Record<string, string>, parents: string[]) => {
      if (parents[0]) git("read-tree", "--reset", "-u", parents[0]);
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      }
      git("add", "--all");
      return git("commit-tree", git("write-tree"), ...parents.flatMap(parent => ["-p", parent]), "-m", label);
    };
    try {
      git("init", "--quiet");
      const base = commit("base", { "CHANGELOG.md": CHANGELOG, "src/measured.ts": "old" }, []);
      const head = commit("edit changelog", {
        "CHANGELOG.md": CHANGELOG.replace("Summary sentence.", "Edited on the branch."),
      }, [base]);
      const result = Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        {
          cwd,
          env: {
            ...env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: "fix/changelog-edit",
            CHANGELOG_BASE: base,
            CHANGELOG_BASE_REF: "next",
            CHANGELOG_HEAD: head,
            CHANGELOG_PR_BODY: "",
          },
        },
      );
      expect(result.exitCode).toBe(1);
      expect(stderrOf(result)).toContain("only release/* branches edit CHANGELOG.md");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("a missing merge base is an error, never a pass", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-changelog-nomb-"));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const commit = (label: string, files: Record<string, string>, parents: string[]) => {
      if (parents[0]) git("read-tree", "--reset", "-u", parents[0]);
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      }
      git("add", "--all");
      return git("commit-tree", git("write-tree"), ...parents.flatMap(parent => ["-p", parent]), "-m", label);
    };
    try {
      git("init", "--quiet");
      const base = commit("base history", { "CHANGELOG.md": CHANGELOG, "src/measured.ts": "old" }, []);
      const head = commit("unrelated history", { "CHANGELOG.md": CHANGELOG, "test/other.test.ts": "x" }, []);
      const result = Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        {
          cwd,
          env: {
            ...env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: "test/unrelated",
            CHANGELOG_BASE: base,
            CHANGELOG_BASE_REF: "next",
            CHANGELOG_HEAD: head,
            CHANGELOG_PR_BODY: "",
          },
        },
      );
      expect(result.exitCode).toBe(1);
      expect(stderrOf(result)).toContain("no merge base");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("a release branch that edits CHANGELOG.md still passes", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-changelog-release-"));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const commit = (label: string, files: Record<string, string>, parents: string[]) => {
      if (parents[0]) git("read-tree", "--reset", "-u", parents[0]);
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      }
      git("add", "--all");
      return git("commit-tree", git("write-tree"), ...parents.flatMap(parent => ["-p", parent]), "-m", label);
    };
    try {
      git("init", "--quiet");
      const base = commit("base", { "CHANGELOG.md": CHANGELOG, "src/measured.ts": "old" }, []);
      const head = commit("release notes", {
        "CHANGELOG.md": CHANGELOG.replace("Summary sentence.", "Release summary."),
      }, [base]);
      const result = Bun.spawnSync(
        [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
        {
          cwd,
          env: {
            ...env,
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: "release/3.24.0",
            CHANGELOG_BASE: base,
            CHANGELOG_BASE_REF: "main",
            CHANGELOG_HEAD: head,
            CHANGELOG_PR_BODY: "",
          },
        },
      );
      expect(stderrOf(result)).toBe("");
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain("release branch");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
