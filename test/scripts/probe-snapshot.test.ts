import { describe, expect, test } from "bun:test";
import {
  collectOwnCascade,
  extractVarCalls,
  resolveCascadeGraph,
  type MatchedRules,
  type StyleSheetMeta,
} from "../../scripts/conformance/probe-snapshot";

const sheets = new Map<string, StyleSheetMeta>([
  ["theme", { origin: "regular", sourceURL: "theme.css", isInline: false }],
  ["button", { origin: "regular", sourceURL: "button.css", isInline: false }],
  ["ripple", { origin: "regular", sourceURL: "ripple.css", isInline: false }],
]);

const rule = (
  selector: string,
  styleSheetId: string,
  cssProperties: Array<{ name: string; value: string; important?: boolean; disabled?: boolean; parsedOk?: boolean }>,
  origin = "regular",
): MatchedRules[number] => ({
  matchingSelectors: [0],
  rule: {
    styleSheetId,
    origin,
    selectorList: { selectors: [{ text: selector }] },
    style: { styleSheetId, cssProperties },
  },
});

describe("probe-snapshot cascade capture", () => {
  test("extractVarCalls handles nested fallbacks and multiple var() calls", () => {
    expect(extractVarCalls("color-mix(in srgb, var(--a, var(--b, #fff)) 10%, var(--c))")).toEqual([
      { name: "--a", fallback: "var(--b, #fff)" },
      { name: "--c" },
    ]);
  });

  test("resolves inherited color, SVG currentColor, and custom-property chains across ancestors", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-on-primary", value: "#123456" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0",
        collectOwnCascade(
          "0/0",
          "0",
          [
            rule(".mtrl-button", "button", [{ name: "color", value: "var(--mtrl-sys-color-primary)" }]),
            rule(".mtrl-button--filled", "button", [
              { name: "--btn-fg", value: "var(--mtrl-sys-color-on-primary)" },
              { name: "color", value: "var(--btn-fg)" },
            ]),
          ],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0/0",
        collectOwnCascade(
          "0/0/0",
          "0/0",
          [rule(".mtrl-button__text", "button", [{ name: "color", value: "inherit" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0/1",
        collectOwnCascade(
          "0/0/1",
          "0/0",
          undefined,
          undefined,
          { cssProperties: [{ name: "fill", value: "currentColor" }] },
          sheets,
        ),
      ],
    ]);

    const resolved = resolveCascadeGraph(graph);
    const labelColor = resolved.get("0/0/0")?.color;
    expect(labelColor).toMatchObject({
      property: "color",
      value: "var(--btn-fg)",
      inherited: true,
      sourceNode: "0/0",
      selector: ".mtrl-button--filled",
      origin: "regular",
      stylesheet: { sourceURL: "button.css", isInline: false },
    });
    expect(labelColor?.customProperties).toEqual([
      {
        name: "--btn-fg",
        value: "var(--mtrl-sys-color-on-primary)",
        branch: "defined",
        sourceNode: "0/0",
        selector: ".mtrl-button--filled",
        origin: "regular",
        stylesheet: { sourceURL: "button.css", isInline: false, startLine: null, startColumn: null },
      },
      {
        name: "--mtrl-sys-color-on-primary",
        value: "#123456",
        branch: "defined",
        sourceNode: "0",
        selector: ":root",
        origin: "regular",
        stylesheet: { sourceURL: "theme.css", isInline: false, startLine: null, startColumn: null },
      },
    ]);

    const svgFill = resolved.get("0/0/1")?.fill;
    expect(svgFill).toMatchObject({
      property: "fill",
      value: "currentColor",
      inherited: false,
      sourceNode: "0/0/1",
      selector: "attribute",
      origin: "attribute",
    });
    expect(svgFill?.currentColor?.sourceNode).toBe("0/0");
    expect(svgFill?.currentColor?.selector).toBe(".mtrl-button--filled");
  });

  test("distinguishes defined vs fallback var() branches and respects !important over inline", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-on-secondary-container", value: "#abcdef" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0",
        collectOwnCascade(
          "0/0",
          "0",
          [
            rule(".mtrl-button--tonal", "button", [
              { name: "color", value: "var(--missing-override, var(--mtrl-sys-color-on-secondary-container))", important: true },
            ]),
          ],
          { cssProperties: [{ name: "color", value: "#000000" }] },
          undefined,
          sheets,
        ),
      ],
      [
        "0/0/0",
        collectOwnCascade(
          "0/0/0",
          "0/0",
          [
            rule(".mtrl-ripple-wave", "ripple", [{ name: "background-color", value: "currentColor" }]),
            rule(".mtrl-ripple-wave.active", "ripple", [{ name: "opacity", value: "var(--mtrl-sys-state-pressed-state-layer-opacity, 0.1)" }]),
          ],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);

    const resolved = resolveCascadeGraph(graph);
    const tonalColor = resolved.get("0/0")?.color;
    expect(tonalColor?.important).toBe(true);
    expect(tonalColor?.selector).toBe(".mtrl-button--tonal");
    expect(tonalColor?.customProperties.map(entry => [entry.name, entry.branch, entry.value])).toEqual([
      ["--missing-override", "fallback", "var(--mtrl-sys-color-on-secondary-container)"],
      ["--mtrl-sys-color-on-secondary-container", "defined", "#abcdef"],
    ]);

    const rippleBg = resolved.get("0/0/0")?.["background-color"];
    expect(rippleBg?.selector).toBe(".mtrl-ripple-wave");
    expect(rippleBg?.currentColor?.sourceNode).toBe("0/0");
    expect(resolved.get("0/0/0")?.opacity?.customProperties[0]).toMatchObject({
      name: "--mtrl-sys-state-pressed-state-layer-opacity",
      branch: "fallback",
      value: "0.1",
    });
  });

  test("falls back to pending-substitution shorthand when var() leaves longhand empty", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-outline", value: "#777777" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0",
        collectOwnCascade(
          "0/0",
          "0",
          [
            rule(".mtrl-button--outlined", "button", [
              { name: "border", value: "1px solid var(--mtrl-sys-color-outline)" },
              { name: "border-top-color", value: "" },
            ]),
          ],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);

    const resolved = resolveCascadeGraph(graph);
    expect(resolved.get("0/0")?.["border-top-color"]).toMatchObject({
      property: "border-top-color",
      value: "1px solid var(--mtrl-sys-color-outline)",
      selector: ".mtrl-button--outlined",
    });
    expect(resolved.get("0/0")?.["border-top-color"]?.customProperties[0]).toMatchObject({
      name: "--mtrl-sys-color-outline",
      branch: "defined",
      value: "#777777",
    });
  });
});
