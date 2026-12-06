import { describe, expect, test } from "bun:test";
import { generate, type ComponentMap } from "../../scripts/conformance/m3-bindings";

const segmented: ComponentMap = {
  fixture: "segmented-button",
  id: "segmented-button",
  caseFor: () => "single/rest",
  parts: { root: "root", label: "label", icon: "selected icon", paint: "first paint" },
};

describe("m3-bindings generator", () => {
  test("segmented-button rest rows are generated with citations", () => {
    const { rows, refusals, skippedState } = generate("segmented-button", segmented);
    // 16 rows without the driver: 10 rest rows (container height; outline colour/width;
    // shape; with-icon icon size; label-text font/size/weight/tracking/line-height)
    // plus the 6 fixture-mounted disabled rows.
    expect(rows.length).toBe(16);
    for (const row of rows) {
      expect(row.key.startsWith("segmented-button/")).toBe(true);
      expect(row.case.length).toBeGreaterThan(0);
      expect(row.spec.url).toBe("https://m3.material.io/components/segmented-buttons/specs");
      expect(row.spec.section.length).toBeGreaterThan(0);
      expect(row.spec.read).toBe("2026-12-06");
      expect(row.probe).toBeTruthy();
    }
    // The composite type token has no single CSS property and is refused, not guessed.
    expect(refusals.map(r => r.token)).toEqual(["md.comp.outlined-segmented-button.label-text.type"]);
    // None of the 29 state tokens is generated before the driver lands.
    expect(skippedState.length).toBe(29);
  });

  test("a token with no rule is refused and listed", () => {
    const { refusals } = generate("segmented-button", segmented, { includeState: true });
    expect(refusals.some(r => r.reason.includes("no rule"))).toBe(true);
  });
});
