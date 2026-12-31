// test/scripts/changelog-fragments.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  assemble,
  changelogJson,
  diffNoteDecision,
  fragmentEntry,
  fragmentFromPullRequestTitle,
  lintChanges,
  MAX_ENTRY_LENGTH,
  parseFragment,
  parseNameStatus,
  renderSection,
  runCheck,
  runDraft,
  SECTION_ORDER,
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

  test("a src/ change without a fragment is not an error by itself; malformed notes stay red", () => {
    expect(rules("feat/x", [change("M", "src/components/button/button.ts")])).toEqual([]);
    expect(diffNoteDecision([change("M", "src/components/button/button.ts")]).needsNote).toBe(true);
    expect(diffNoteDecision([
      change("M", "src/components/button/button.ts"),
      change("M", ".changes/other.md"),
    ]).needsNote).toBe(true);
    expect(diffNoteDecision([
      change("M", "src/components/button/button.ts"),
      change("A", ".changes/button.md"),
    ]).needsNote).toBe(false);
    // Moving a file from outside into .changes/ counts as a new note; nested .changes/sub/note.md does not.
    expect(diffNoteDecision([
      change("M", "src/components/button/button.ts"),
      { status: "R100", from: "docs/button-note.md", path: ".changes/fixture.md" },
    ])).toEqual({
      srcPaths: ["src/components/button/button.ts"],
      addedNotes: [".changes/fixture.md"],
      needsNote: false,
    });
    expect(diffNoteDecision([
      change("M", "src/components/button/button.ts"),
      change("A", ".changes/button/add.md"),
    ]).needsNote).toBe(true);
    // Moving an existing note, malformed nested notes, and deleting nested notes stay red.
    expect(rules("feat/x", [{ status: "R100", from: ".changes/a.md", path: ".changes/b.md" }]))
      .toEqual([".changes/a.md: fragments are deleted by the release assembler, not by a pull request"]);
    expect(rules("feat/x", [change("A", ".changes/button/add.md")], new Map([[".changes/button/add.md", "No header."]])))
      .toEqual(['.changes/button/add.md: expected "Section:" or "Migration:" on line 1, got "No header."']);
    expect(rules("feat/x", [change("D", ".changes/button/old.md")]))
      .toEqual([".changes/button/old.md: fragments are deleted by the release assembler, not by a pull request"]);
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
    // A move out of src/ still changed src code, so it needs a note (notice, not lint error).
    expect(rules("fix/x", [{ status: "R100", from: "src/old.ts", path: "docs/old.ts" }])).toEqual([]);
    expect(diffNoteDecision([{ status: "R100", from: "src/old.ts", path: "docs/old.ts" }])).toEqual({
      srcPaths: ["src/old.ts"],
      addedNotes: [],
      needsNote: true,
    });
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
    expect(diffNoteDecision(parseNameStatus("M\0src/é.ts\0")).needsNote).toBe(true);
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

  test("accepts five released fragments, including two FAB notes for one entry, without a new import", () => {
    const notes = {
      "fab-position-default": "**FAB**: Changing or removing `position` on both FABs now updates in place without dropping focus. Removal still restores the configured default. (#2388)",
      "fab-position-focus": "**FAB**: Changing or removing `position` on both FABs now updates in place without dropping focus. Removal still restores the configured default. (#2388)",
      "progress-indeterminate-aria-value": "**Progress**: Updating an indeterminate indicator no longer exposes a numeric accessibility value. (#2363)",
      "slider-empty-aria-label": "**Slider**: An empty `aria-label` on `<m-slider>` counts as none, so the handles take their name from the label again. (#2414)",
      "tabs-indicator-scroll": "**Tabs**: The indicator of a scrollable row stays on its tab while the row scrolls, and a scroll no longer cuts its slide short. (#2597)",
    };
    const changelog = older.replace("- Stable fix.", [...new Set(Object.values(notes))].map(note => "- " + note).join("\n"));
    const files = Object.fromEntries(Object.entries(notes).map(([name, text]) => [`.changes/${name}.md`, `Section: Fixed\n\n${text}\n`]));
    fixture(({ commit, check, base, main }) => {
      const deleted = Object.fromEntries(Object.keys(files).map(path => [path, null]));
      const result = check(commit("remove shipped notes", deleted, [base, main]));
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
    }, { common: { "CHANGELOG.md": changelog }, base: files, main: { "main.txt": "release" } });
  });

  const oldPath = ".changes/old.md";
  const oldNote = "Section: Fixed\n\nStable fix.\nSecond line.\n";
  const oldLog = older.replace("- Stable fix.", "- Stable fix.\n  Second line.");
  test.each(["\n\n  Second paragraph.", "\n\tTabbed.", "\nUnindented."])("refuses a truncated entry before %p", tail => {
    fixture(({ commit, check, base, main }) => {
      const merged = commit("remove note", { [oldPath]: null }, [base, main]);
      expect(check(merged).stderr.toString()).toContain(`${oldPath}: fragments are deleted by the release assembler`);
    }, {
      common: { "CHANGELOG.md": older.replace("- Stable fix.", "- Stable fix." + tail) },
      base: { [oldPath]: "Section: Fixed\n\nStable fix.\n" },
      main: { "main.txt": "release" },
    });
  });

  test.each(["one parent", "already merged main"])("refuses a released deletion with %s", kind => {
    fixture(({ commit, check, base, common }) => {
      const head = commit("remove note", { [oldPath]: null }, kind === "one parent" ? [base] : [base, common]);
      expect(check(head).stderr.toString()).toContain(`${oldPath}: fragments are deleted by the release assembler`);
    }, { common: { "CHANGELOG.md": oldLog }, base: { [oldPath]: oldNote }, main: { "main.txt": "release" } });
  });

  test.each([
    ["duplicate version", oldLog + "\n" + oldLog.slice(oldLog.indexOf("## [3.14.2]")), null, null, oldNote, false],
    ["wrong section", oldLog, oldLog, oldLog, oldNote.replace("Fixed", "Added"), false],
    ["different continuation", oldLog, oldLog, oldLog, oldNote.replace("Second", "Other"), false],
    ["still on main", oldLog, oldLog, oldLog, oldNote, true],
    ["only Unreleased", oldLog.replace("## [3.14.2] - 2026-11-17", ""), null, null, oldNote, false],
    ["preview", oldLog.replace("## [3.14.2]", "## [3.14.2-next.1]"), null, null, oldNote, false],
    ["undated", oldLog.replace("## [3.14.2] - 2026-11-17", "## [3.14.2]"), null, null, oldNote, false],
    ["parents differ", oldLog, oldLog.replace("Second line.", "Other line."), oldLog, oldNote, false],
    ["changed in the merge", oldLog, oldLog, oldLog.replace("Second line.", "Other line."), oldNote, false],
  ] as const)("refuses an older fragment deletion with %s", (_, before, released, result, note, onMain) => {
    fixture(({ commit, check, base, main }) => {
      const merged = commit("remove note", { "CHANGELOG.md": result ?? before, [oldPath]: null }, [base, main]);
      expect(check(merged).stderr.toString()).toContain(`${oldPath}: fragments are deleted by the release assembler`);
    }, {
      common: { "CHANGELOG.md": before },
      base: { [oldPath]: note },
      main: { "CHANGELOG.md": released ?? before, ...(onMain ? { [oldPath]: note } : {}) },
    });
  });

  test("allows the exact stable section, link and main source change on a two-parent merge into next", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", resolved, [base, main]);
      const accepted = check(head);
      expect(accepted.stdout.toString()).toContain("verified main merge into next");
      expect(accepted.exitCode).toBe(0);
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

  const twoStable = imported.replace(section, newerSection + section).replace(link, newerLink + "\n" + link);

  test("accepts two stable releases together in descending version order", () => {
    fixture(({ commit, check, base, main }) => {
      expect(check(commit("ordered import", { ...resolved, "CHANGELOG.md": twoStable }, [base, main])).exitCode).toBe(0);
    });
  });

  test("accepts advancing the unreleased comparison to the newest imported release", () => {
    fixture(({ commit, check, base, main }) => {
      const advanced = twoStable.replace("v3.15.0-next.1...HEAD", "v3.14.3...HEAD");
      expect(check(commit("advance to newest import", { ...resolved, "CHANGELOG.md": advanced }, [base, main])).exitCode).toBe(0);
    });
  });

  test("rejects advancing the unreleased comparison to an older imported release", () => {
    fixture(({ commit, check, base, main }) => {
      const oldComparison = twoStable.replace("v3.15.0-next.1...HEAD", "v3.14.2...HEAD");
      expect(check(commit("advance to older import", { ...resolved, "CHANGELOG.md": oldComparison }, [base, main])).exitCode).toBe(1);
    });
  });

  test("rejects two stable releases imported in ascending version order", () => {
    fixture(({ commit, check, base, main }) => {
      const reversed = twoStable.replace(newerSection + section, section + newerSection);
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
    });
  });

  test("a named resolution accepts a hand-resolved main-touched path", () => {
    fixture(({ commit, check, base, main }) => {
      const head = commit("sync", { ...resolved, "src/measured.ts": "hand resolution" }, [base, main]);
      expect(check(head, "next", "Merge-resolution: src/measured.ts").exitCode).toBe(0);
    });
  });

  test("a fragment accepts a hand-resolved main-touched path", () => {
    fixture(({ commit, check, base, main }) => {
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

  test("gives a notice and stays green for an unrelated source path without a fragment in a mixed sync", () => {
    fixture(({ commit, check, base, main }) => {
      const result = check(commit("sync", { ...resolved, "src/unrelated.ts": "new" }, [base, main]));
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain("notice:");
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

describe("maintainer note draft", () => {
  const script = resolve(import.meta.dir, "../../scripts/changelog-fragments.ts");

  test("fragmentFromPullRequestTitle proposes .changes/pr-N.md and validates the entry", () => {
    expect(fragmentFromPullRequestTitle("fix(menu): keep focus inside the panel", 42)).toEqual({
      path: ".changes/pr-42.md",
      section: "Fixed",
      text: "**Menu**: keep focus inside the panel (#42)",
    });
    expect(fragmentFromPullRequestTitle("feat(button)!: drop the legacy size", 43).section).toBe("Changed");
    expect(fragmentFromPullRequestTitle("fix(elements): keep label", 44, ["src/elements/slider.ts"]).text)
      .toBe("**Slider**: keep label (#44)");
    expect(() => fragmentFromPullRequestTitle("Update button", 45, ["src/components/button/a.ts"])).toThrow(/not conventional/);
    expect(() => fragmentFromPullRequestTitle(`fix(button): ${"a".repeat(MAX_ENTRY_LENGTH)}`, 46)).toThrow(/exceeds/);
  });

  describe("shared repository behaviours", () => {
    let cwd = "";
    const shas = {} as Record<string, string>;
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const r = Bun.spawnSync(["git", ...args], { cwd, env: gitEnv, stdout: "pipe", stderr: "pipe" });
      if (!r.success) throw new Error(`git ${args[0]} failed: ${r.stderr.toString()}`);
      return r.stdout.toString().trim();
    };

    beforeAll(() => {
      cwd = mkdtempSync(join(tmpdir(), "material-changelog-draft-"));
      git("init", "--quiet", "-b", "next");
      mkdirSync(join(cwd, "src/components/button"), { recursive: true });
      mkdirSync(join(cwd, ".changes"), { recursive: true });
      writeFileSync(join(cwd, "CHANGELOG.md"), CHANGELOG);
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 1;\n");
      writeFileSync(join(cwd, ".changes/existing.md"), "Section: Fixed\n\n**Menu**: Earlier fix. (#10)\n");
      git("add", "--all"); git("commit", "-m", "base");
      shas.base = git("rev-parse", "HEAD");

      git("checkout", "-b", "fix/button-42", shas.base);
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 2;\n");
      writeFileSync(join(cwd, ".changes/existing.md"), "Section: Fixed\n\n**Menu**: Earlier fix, clarified. (#10)\n");
      git("add", "--all"); git("commit", "-m", "fix(button): keep pressed layer");
      shas.btn42 = git("rev-parse", "HEAD");

      writeFileSync(join(cwd, ".changes/custom.md"), "Section: Fixed\n\n**Button**: Custom note. (#99)\n");
      git("add", "--all"); git("commit", "-m", "add note");
      shas.btn42WithNote = git("rev-parse", "HEAD");

      git("checkout", "-b", "refactor/move-43", shas.base);
      mkdirSync(join(cwd, "docs"), { recursive: true });
      git("mv", "src/components/button/a.ts", "docs/a.ts");
      git("commit", "-m", "refactor: move helper out of src");
      shas.rename43 = git("rev-parse", "HEAD");

      git("checkout", "-b", "main-work", shas.base);
      mkdirSync(join(cwd, "src/solid"), { recursive: true });
      writeFileSync(join(cwd, "src/solid/create.ts"), "export const s = 1;\n");
      git("add", "--all"); git("commit", "-m", "main fix");
      shas.mainTip = git("rev-parse", "HEAD");

      git("checkout", "-b", "sync/pure", shas.base);
      git("merge", "--no-ff", shas.mainTip, "-m", "sync main");
      shas.pureSync = git("rev-parse", "HEAD");

      git("checkout", "-b", "sync/mixed", shas.base);
      git("merge", "--no-ff", "--no-commit", shas.mainTip);
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 3;\n");
      git("add", "--all"); git("commit", "-m", "mixed sync");
      shas.mixedSync = git("rev-parse", "HEAD");

      git("checkout", "-b", "fix/move-note-46", shas.base);
      mkdirSync(join(cwd, "docs"), { recursive: true });
      writeFileSync(join(cwd, "docs/button-note.md"), "Section: Fixed\n\n**Button**: Moved note. (#46)\n");
      git("add", "--all"); git("commit", "-m", "seed doc note");
      shas.moveBase = git("rev-parse", "HEAD");
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 4;\n");
      git("mv", "docs/button-note.md", ".changes/fixture.md");
      git("add", "--all"); git("commit", "-m", "fix(button): move note into .changes");
      shas.move46 = git("rev-parse", "HEAD");

      git("checkout", "-b", "fix/nested-47", shas.base);
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 5;\n");
      mkdirSync(join(cwd, ".changes/button"), { recursive: true });
      writeFileSync(join(cwd, ".changes/button/add.md"), "Section: Fixed\n\n**Button**: Nested note. (#47)\n");
      git("add", "--all"); git("commit", "-m", "fix(button): nested note");
      shas.nested47 = git("rev-parse", "HEAD");

      git("checkout", "-b", "next-ahead", shas.base);
      writeFileSync(join(cwd, "src/components/button/a.ts"), "export const a = 6;\n");
      git("add", "--all"); git("commit", "-m", "next-only src change");
      shas.nextTip = git("rev-parse", "HEAD");
      git("checkout", "-b", "docs/only-48", shas.nextTip);
      mkdirSync(join(cwd, "docs"), { recursive: true });
      writeFileSync(join(cwd, "docs/readme.md"), "docs only\n");
      git("add", "--all"); git("commit", "-m", "docs: readme");
      shas.docs48 = git("rev-parse", "HEAD");

      git("checkout", "-b", "main-release", shas.base);
      const released315 = CHANGELOG
        .replace("## [3.14.1]", "## [3.15.0] - 2026-12-30\n\n### Fixed\n\n- **Components**: Main release fix. (#49)\n\n## [3.14.1]")
        .replace("[3.14.1]:", "[3.15.0]: https://github.com/floor/material/compare/v3.14.1...v3.15.0\n[3.14.1]:");
      writeFileSync(join(cwd, "CHANGELOG.md"), released315);
      mkdirSync(join(cwd, "src/solid"), { recursive: true });
      writeFileSync(join(cwd, "src/solid/create.ts"), "export const s = 2;\n");
      git("add", "--all"); git("commit", "-m", "release 3.15.0");
      shas.mainRelTip = git("rev-parse", "HEAD");

      git("checkout", "-b", "sync/by-hand-pure", shas.base);
      git("merge", "--no-ff", "--no-commit", shas.mainRelTip);
      writeFileSync(join(cwd, "CHANGELOG.md"), released315);
      git("add", "--all"); git("commit", "-m", "forward-merge 3.15.0");
      shas.handPure = git("rev-parse", "HEAD");

      git("checkout", "-b", "sync/by-hand-unresolved", shas.base);
      git("merge", "--no-ff", "--no-commit", shas.mainRelTip);
      writeFileSync(join(cwd, "CHANGELOG.md"), released315);
      writeFileSync(join(cwd, "src/solid/create.ts"), "export const s = 99;\n");
      git("add", "--all"); git("commit", "-m", "hand-resolved without declaration");
      shas.handUnresolved = git("rev-parse", "HEAD");

      git("checkout", "-b", "fix/edit-cl-on-main", shas.mainRelTip);
      writeFileSync(join(cwd, "CHANGELOG.md"), `${released315}\n`);
      git("add", "--all"); git("commit", "-m", "edit changelog against main");
      shas.editClOnMain = git("rev-parse", "HEAD");

      git("update-ref", "refs/remotes/origin/main", shas.mainRelTip);
      git("update-ref", "refs/remotes/origin/next", shas.base);
    });

    afterAll(() => {
      if (cwd) rmSync(cwd, { recursive: true, force: true });
    });

    test("missing note with edited unrelated note gives a notice, drafts .changes/pr-N.md, and never overwrites", async () => {
      const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/button-42", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.btn42 };
      const checkRes = await runCheck({ cwd, env });
      expect(checkRes.ok, checkRes.errors.join("\n")).toBe(true);
      expect(checkRes.output).toContain("notice:");

      const draftRes = await runDraft("42", "fix(button): keep pressed layer", { cwd, env });
      expect(draftRes.status).toBe("written");
      const written = await Bun.file(join(cwd, ".changes/pr-42.md")).text();
      expect(written).toBe("Section: Fixed\n\n**Button**: keep pressed layer (#42)\n");
      expect(fragmentEntry(parseFragment(".changes/pr-42.md", written)).pr).toBe(42);

      await expect(runDraft("42", "fix(button): other wording", { cwd, env })).rejects.toThrow(/already exists/);
      expect(await Bun.file(join(cwd, ".changes/pr-42.md")).text()).toBe(written);
      rmSync(join(cwd, ".changes/pr-42.md"));
    });

    test("an added valid note in the diff makes draft a no-op", async () => {
      const env = { GITHUB_HEAD_REF: "fix/button-42", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.btn42WithNote };
      const res = await runDraft("42", "fix(button): keep pressed layer", { cwd, env });
      expect(res.status).toBe("exists");
      expect(await Bun.file(join(cwd, ".changes/pr-42.md")).exists()).toBe(false);
    });

    test("renaming a file out of src/ drafts using the old src/ path", async () => {
      const env = { GITHUB_HEAD_REF: "refactor/move-43", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.rename43 };
      const res = await runDraft("43", "refactor: move helper out of src", { cwd, env });
      expect(res.status).toBe("written");
      expect(await Bun.file(join(cwd, ".changes/pr-43.md")).text()).toBe("Section: Changed\n\n**Button**: move helper out of src (#43)\n");
      rmSync(join(cwd, ".changes/pr-43.md"));
    });

    test("pure verified main sync writes nothing; mixed sync drafts for remaining own src/", async () => {
      git("update-ref", "refs/remotes/origin/main", shas.mainTip);
      try {
        const pure = await runDraft("44", "chore: sync main", {
          cwd,
          env: { GITHUB_HEAD_REF: "sync/pure", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.pureSync },
        });
        expect(pure.status).toBe("not-needed");
        expect(await Bun.file(join(cwd, ".changes/pr-44.md")).exists()).toBe(false);

        const mixed = await runDraft("45", "fix: keep button fix", {
          cwd,
          env: { GITHUB_HEAD_REF: "sync/mixed", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.mixedSync },
        });
        expect(mixed.status).toBe("written");
        expect(await Bun.file(join(cwd, ".changes/pr-45.md")).text()).toBe("Section: Fixed\n\n**Button**: keep button fix (#45)\n");
        rmSync(join(cwd, ".changes/pr-45.md"));
      } finally {
        git("update-ref", "refs/remotes/origin/main", shas.mainRelTip);
      }
    });

    test("moving a note from outside into .changes/ counts in both check and draft", async () => {
      const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/move-note-46", CHANGELOG_BASE: shas.moveBase, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.move46 };
      const checkRes = await runCheck({ cwd, env });
      expect(checkRes.ok, checkRes.errors.join("\n")).toBe(true);
      expect(checkRes.output).not.toContain("notice:");
      const draftRes = await runDraft("46", "fix(button): move note into .changes", { cwd, env });
      expect(draftRes.status).toBe("exists");
      expect(await Bun.file(join(cwd, ".changes/pr-46.md")).exists()).toBe(false);
    });

    test("nested .changes/button/add.md does not count as coverage for check or draft", async () => {
      const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/nested-47", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.nested47 };
      const checkRes = await runCheck({ cwd, env });
      expect(checkRes.ok, checkRes.errors.join("\n")).toBe(true);
      expect(checkRes.output).toContain("notice:");
      const draftRes = await runDraft("47", "fix(button): nested note", { cwd, env });
      expect(draftRes.status).toBe("written");
      expect(await Bun.file(join(cwd, ".changes/pr-47.md")).text()).toBe("Section: Fixed\n\n**Button**: nested note (#47)\n");
      rmSync(join(cwd, ".changes/pr-47.md"));
    });

    test("without CHANGELOG_BASE, check and draft default to origin/next rather than origin/main", async () => {
      git("update-ref", "refs/remotes/origin/next", shas.nextTip);
      try {
        const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "docs/only-48", CHANGELOG_HEAD: shas.docs48 };
        const checkRes = await runCheck({ cwd, env });
        expect(checkRes.ok, checkRes.errors.join("\n")).toBe(true);
        expect(checkRes.output).toContain("no src/ change");
        expect(checkRes.output).not.toContain("notice:");
        const draftRes = await runDraft("48", "docs: readme", { cwd, env });
        expect(draftRes.status).toBe("not-needed");
        expect(await Bun.file(join(cwd, ".changes/pr-48.md")).exists()).toBe(false);
      } finally {
        git("update-ref", "refs/remotes/origin/next", shas.base);
      }
    });

    test("by hand, check and draft both treat origin/next as baseRef next; undeclared hand resolution fails; explicit origin/main stays main", async () => {
      const pureEnv = { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "sync/by-hand-pure", CHANGELOG_HEAD: shas.handPure };
      const pureCheck = await runCheck({ cwd, env: pureEnv });
      expect(pureCheck.ok, pureCheck.errors.join("\n")).toBe(true);
      expect(pureCheck.output).toContain("verified main merge into next");
      const pureDraft = await runDraft("49", "chore: forward-merge 3.15.0", { cwd, env: pureEnv });
      expect(pureDraft.status).toBe("not-needed");
      expect(await Bun.file(join(cwd, ".changes/pr-49.md")).exists()).toBe(false);

      const unresolved = await runCheck({
        cwd,
        env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "sync/by-hand-unresolved", CHANGELOG_HEAD: shas.handUnresolved },
      });
      expect(unresolved.ok).toBe(false);
      expect(unresolved.errors.join("\n")).toContain("Merge-resolution: src/solid/create.ts");

      const explicitMain = await runCheck({
        cwd,
        env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/edit-cl-on-main", CHANGELOG_BASE: "origin/main", CHANGELOG_HEAD: shas.editClOnMain },
      });
      expect(explicitMain.ok).toBe(false);
      expect(explicitMain.errors.join("\n")).toContain("only release/* branches edit CHANGELOG.md");
      expect(explicitMain.errors.join("\n")).not.toContain("main release import rejected");
    });

    test("draft CLI subcommand writes .changes/pr-N.md", async () => {
      const res = Bun.spawnSync(
        [process.execPath, script, "draft", "50", "fix(button): cli smoke test"],
        {
          cwd,
          env: { ...gitEnv, GITHUB_HEAD_REF: "fix/button-42", CHANGELOG_BASE: shas.base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: shas.btn42 },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      expect(res.exitCode, res.stderr.toString()).toBe(0);
      expect(await Bun.file(join(cwd, ".changes/pr-50.md")).text()).toBe("Section: Fixed\n\n**Button**: cli smoke test (#50)\n");
      rmSync(join(cwd, ".changes/pr-50.md"));
    });

    test("runCheck({ cwd, env }) checks release outside credits in the target cwd and env", async () => {
      const releaseCwd = mkdtempSync(join(tmpdir(), "material-changelog-release-credit-"));
      const rGit = (args: string[], extraEnv: Record<string, string> = {}) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: releaseCwd, env: { ...gitEnv, ...extraEnv }, stdout: "pipe", stderr: "pipe" });
        if (!res.success) throw new Error(`git ${args[0]} failed: ${res.stderr.toString()}`);
        return res.stdout.toString().trim();
      };
      const apiCalls: string[] = [];
      const api = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(req) {
          apiCalls.push(new URL(req.url).pathname);
          return Response.json({ author: { login: "alice-contrib", type: "User" } });
        },
      });
      try {
        rGit(["init", "--quiet"]);
        const baseChangelog = "# Changelog\n\n## [3.14.0] - 2026-11-15\n\n### Fixed\n\n- **Button**: Earlier fix. (#10)\n";
        writeFileSync(join(releaseCwd, "package.json"), JSON.stringify({ name: "material", version: "3.14.0" }, null, 2));
        writeFileSync(join(releaseCwd, "CHANGELOG.md"), baseChangelog);
        rGit(["add", "--all"]);
        rGit(["commit", "--quiet", "-m", "chore(release): 3.14.0"]);
        const baseSha = rGit(["rev-parse", "HEAD"]);
        rGit(["tag", "v3.14.0"]);

        const nextChangelog = [
          "# Changelog",
          "",
          "## [3.14.1] - 2026-11-16",
          "",
          "### Fixed",
          "",
          "- **Button**: Missing credit fix. (#11)",
          "",
          "## [3.14.0] - 2026-11-15",
          "",
          "### Fixed",
          "",
          "- **Button**: Earlier fix. (#10)",
          "",
          "[3.14.1]: https://github.com/floor/material/compare/v3.14.0...v3.14.1",
          "",
        ].join("\n");
        writeFileSync(join(releaseCwd, "package.json"), JSON.stringify({ name: "material", version: "3.14.1" }, null, 2));
        writeFileSync(join(releaseCwd, "CHANGELOG.md"), nextChangelog);
        rGit(["add", "--all"]);
        rGit(["commit", "--quiet", "-m", "fix(button): outside fix"], {
          GIT_AUTHOR_NAME: "Alice",
          GIT_AUTHOR_EMAIL: "alice@external.example",
        });
        const headSha = rGit(["rev-parse", "HEAD"]);

        const checkRes = await runCheck({
          cwd: releaseCwd,
          env: {
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_HEAD_REF: "release/3.14.1",
            CHANGELOG_BASE: baseSha,
            CHANGELOG_BASE_REF: "main",
            CHANGELOG_HEAD: headSha,
            GITHUB_API_URL: api.url.origin,
            GITHUB_REPOSITORY: "floor/material",
          },
        });
        expect(apiCalls.some(path => path.endsWith(`/repos/floor/material/commits/${headSha}`))).toBe(true);
        expect(checkRes.ok).toBe(false);
        expect(checkRes.errors.join("\n")).toContain("@alice-contrib");
      } finally {
        api.stop(true);
        rmSync(releaseCwd, { recursive: true, force: true });
      }
    });
  });
});
