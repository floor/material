import { describe, expect, test } from "bun:test";
import { checkMissingFixtures, type MissingFixture, type MissingFixtureRow } from "./missing-fixtures";

const row = (issueKey: string, issue = 1000): MissingFixtureRow => ({ token: `md.comp.${issueKey}`, issue, issueKey });

describe("missing-fixture ownership", () => {
  test("accepts fixtures named after the prefix of every row they list", () => {
    const actual = [row("dialog/with-icon"), row("full-screen-dialog/on-scroll")];
    const fixtures: MissingFixture[] = [
      { component: "dialog", rows: [row("dialog/with-icon")] },
      { component: "full-screen-dialog", rows: [row("full-screen-dialog/on-scroll")] },
    ];
    expect(checkMissingFixtures(actual, fixtures)).toEqual([]);
  });

  test("fails when a row is listed in a file named after another prefix", () => {
    const actual = [row("dialog/with-icon"), row("full-screen-dialog/on-scroll")];
    const fixtures: MissingFixture[] = [
      { component: "dialog", rows: [row("dialog/with-icon")] },
      { component: "stray", rows: [row("full-screen-dialog/on-scroll")] },
    ];
    expect(checkMissingFixtures(actual, fixtures)).toEqual([
      "stray.missing.json: file named after no missing-row issueKey prefix",
      "full-screen-dialog: missing fixture full-screen-dialog.missing.json",
      "stray.missing.json: md.comp.full-screen-dialog/on-scroll (full-screen-dialog/on-scroll) must start with stray/",
    ]);
  });

  test("fails on a file named after no component, even when empty", () => {
    const actual = [row("dialog/with-icon")];
    const fixtures: MissingFixture[] = [
      { component: "dialog", rows: [row("dialog/with-icon")] },
      { component: "stray", rows: [] },
    ];
    expect(checkMissingFixtures(actual, fixtures)).toEqual(["stray.missing.json: file named after no missing-row issueKey prefix"]);
  });

  test("fails on a row moved between two real components", () => {
    const actual = [row("dialog/with-icon"), row("menu/section-label")];
    const fixtures: MissingFixture[] = [
      { component: "dialog", rows: [row("dialog/with-icon"), row("menu/section-label")] },
      { component: "menu", rows: [] },
    ];
    expect(checkMissingFixtures(actual, fixtures)).toEqual([
      "dialog.missing.json: md.comp.menu/section-label (menu/section-label) must start with dialog/",
    ]);
  });

  test("fails on an unlisted row, a stale row, a wrong issue and a duplicate", () => {
    const actual = [row("dialog/with-icon"), row("dialog/extra"), row("menu/section-label")];
    const fixtures: MissingFixture[] = [
      { component: "dialog", rows: [row("dialog/with-icon", 999), row("dialog/with-icon", 999)] },
      { component: "menu", rows: [row("menu/gone")] },
    ];
    expect(checkMissingFixtures(actual, fixtures)).toEqual([
      "md.comp.dialog/with-icon: listed in both dialog.missing.json and dialog.missing.json",
      "md.comp.dialog/with-icon: dialog.missing.json says issue 999 (dialog/with-icon), resolver says 1000 (dialog/with-icon)",
      "md.comp.dialog/extra: missing row not listed in any fixture",
      "md.comp.menu/section-label: missing row not listed in any fixture",
      "md.comp.menu/gone: listed in menu.missing.json but no longer missing",
    ]);
  });
});
