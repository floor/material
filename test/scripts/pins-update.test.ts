import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeCombinedPins } from "../../scripts/pins-update";
import { releaseBaselineDiff } from "../../scripts/stylesheet-pins";

describe("pins:update --combined", () => {
  test("updates ssr.modes.inline in scripts/fixtures/sass-config-release-baseline.json", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pins-update-ssr-inline."));
    try {
      const fixtureDir = join(dir, "scripts/fixtures");
      mkdirSync(fixtureDir, { recursive: true });
      const oldInline = "eaa4ccaaae6fb9b4d5b869cacaab7c50d162aa587c1a4d2ce40ad551458d9b28";
      const newInline = "0282921d00000000000000000000000000000000000000000000000000000000";
      const pinned = {
        buildInputs: { "scripts/build.ts": "1".repeat(64) },
        sources: { main: "2".repeat(64) },
        payloads: { "elements/styles.js": "3".repeat(64), "styles.css": "4".repeat(64) },
        contrastSplit: { sha256: "5".repeat(64), length: 100 },
        ssr: { modes: { inline: oldInline, link: "6".repeat(64) } },
      };
      const measured = {
        ...pinned,
        ssr: { modes: { inline: newInline, link: "6".repeat(64) } },
      };
      const fixture = { ...pinned, ssr: { rows: [{ id: "row-1" }], modes: pinned.ssr.modes } };
      const fixturePath = join(fixtureDir, "sass-config-release-baseline.json");
      writeFileSync(fixturePath, `${JSON.stringify(fixture, null, 2)}\n`);

      const diff = releaseBaselineDiff(measured, pinned);
      expect(diff).toEqual([`~ ssr.modes.inline: ${JSON.stringify(oldInline)} -> ${JSON.stringify(newInline)}`]);

      const wrote = await writeCombinedPins(dir, {
        fixture: fixture as never,
        measured: measured as never,
        pinned: pinned as never,
        diff,
      });
      expect(wrote).toBe(true);

      const updated = JSON.parse(readFileSync(fixturePath, "utf8")) as typeof fixture;
      expect(updated.ssr.modes.inline).toBe(newInline);
      expect(updated.ssr.modes.link).toBe("6".repeat(64));
      expect(updated.ssr.rows).toEqual([{ id: "row-1" }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
