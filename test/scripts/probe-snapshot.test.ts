import { describe, expect, test } from "bun:test";
import {
  collectOwnCascade,
  extractVarCalls,
  resolveCascadeGraph,
  type MatchedRules,
  type StyleSheetMeta,
} from "../../scripts/conformance/probe-snapshot";
import { snapshotCases } from "../../scripts/conformance/probe-snapshot-bindings";
import { bindProbeTokens } from "../../scripts/conformance/probe-bindings";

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

  test("binder resolves inherited color, currentColor state layer, and held ripple via cascade proof", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [
            { name: "--mtrl-sys-color-primary", value: "#112233" },
            { name: "--mtrl-sys-color-on-primary", value: "#445566" },
            { name: "--mtrl-sys-state-pressed-state-layer-opacity", value: "0.1" },
          ])],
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
            rule(".mtrl-button--filled", "button", [{ name: "color", value: "var(--mtrl-sys-color-on-primary)" }]),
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
          [
            rule(".mtrl-ripple-wave", "ripple", [{ name: "background-color", value: "currentColor" }]),
            rule(".mtrl-ripple-wave.active", "ripple", [{ name: "opacity", value: "var(--mtrl-sys-state-pressed-state-layer-opacity)" }]),
          ],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);
    const cascades = resolveCascadeGraph(graph);

    const cases = snapshotCases({
      schema: 1,
      component: "button",
      engine: "chromium",
      theme: { kind: "probe", source: null, css: [] },
      caseCount: 1,
      complete: true,
      exit: 0,
      cases: [{
        id: "filled/m/pressed",
        state: "pressed",
        proof: {
          status: "verified",
          witnesses: [
            { kind: "fixture", node: "0/0", selector: ".mtrl-button:active" },
            { kind: "native", node: "0/0", selector: ".mtrl-button" },
          ],
          held: {
            state: "pressed",
            nodes: [
              { node: "0/0", classes: ["mtrl-button", "mtrl-button--filled"], matchedStateSelectors: [":active"], paintsLayer: true },
              { node: "0/0/1", classes: ["mtrl-ripple-wave", "active"], matchedStateSelectors: [".mtrl-ripple-wave.active:not(.fade-out)"], paintsLayer: true },
            ],
          },
        },
        context: { config: { variant: "filled", size: "m" } },
        nodes: [
          {
            id: "0/0",
            parent: "0",
            parts: ["root"],
            selectors: [".mtrl-button", ".mtrl-button--filled"],
            style: { color: "rgb(68, 85, 102)" },
            paint: { visible: true, opacity: 1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0"),
          },
          {
            id: "0/0/0",
            parent: "0/0",
            parts: ["text"],
            selectors: [".mtrl-button__text"],
            style: { color: "rgb(68, 85, 102)" },
            paint: { visible: true, opacity: 1, width: 48, height: 20 },
            ownText: "Button",
            cascade: cascades.get("0/0/0"),
          },
          {
            id: "0/0/1",
            parent: "0/0",
            parts: ["state-layer"],
            selectors: [".mtrl-ripple-wave", ".mtrl-ripple-wave.active"],
            style: { "background-color": "rgb(68, 85, 102)", opacity: "0.1" },
            paint: { visible: true, opacity: 0.1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0/1"),
          },
        ],
      }],
    });

    const results = bindProbeTokens({
      roles: [
        { id: "md.sys.color.primary", kind: "colour", markers: [{ value: "#112233", channel: "rgb" }] },
        { id: "md.sys.color.on-primary", kind: "colour", markers: [{ value: "#445566", channel: "rgb" }] },
      ],
      cases,
      sidecar: [
        { selector: ".mtrl-button", part: "container", property: "color", role: "md.sys.color.primary", channel: "rgb" },
        { selector: ".mtrl-button--filled", part: "container", property: "color", role: "md.sys.color.on-primary", channel: "rgb" },
      ],
      parts: [{ selector: ".mtrl-button__text", part: "label" }],
      targets: [
        {
          token: "md.comp.button.filled.pressed.label-text.color",
          component: "button",
          role: "md.sys.color.on-primary",
          part: "label-text",
          property: "color",
          state: "pressed",
          context: { variant: "filled", size: "m" },
        },
        {
          token: "md.comp.button.filled.pressed.state-layer.color",
          component: "button",
          role: "md.sys.color.on-primary",
          part: "state-layer",
          property: "background-color",
          state: "pressed",
          context: { variant: "filled", size: "m" },
        },
        // Negative control: overridden rule (.mtrl-button -> primary) must NOT bind.
        {
          token: "md.comp.button.filled.pressed.wrong-role.color",
          component: "button",
          role: "md.sys.color.primary",
          part: "label-text",
          property: "color",
          state: "pressed",
          context: { variant: "filled", size: "m" },
        },
      ],
    });

    expect(results[0]?.state).toBe("bound");
    expect(results[0]?.candidates[0]?.inheritance).toEqual({
      ancestor: "0/0",
      paintedElement: "0/0/0",
      partSelector: ".mtrl-button__text",
    });
    expect(results[1]?.state).toBe("bound");
    expect(results[1]?.candidates[0]?.element).toBe("0/0/1");
    expect(results[1]?.candidates[0]?.interaction).toEqual({
      node: "0/0/1",
      selector: ".mtrl-ripple-wave.active:not(.fade-out)",
    });
    expect(results[2]?.state).not.toBe("bound");
  });

  test("negative control: pressed layer does not bind with only a hover receipt", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-on-primary", value: "#445566" }])],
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
          [rule(".mtrl-button--filled", "button", [{ name: "color", value: "var(--mtrl-sys-color-on-primary)" }])],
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
          [rule(".mtrl-ripple-wave", "ripple", [{ name: "background-color", value: "currentColor" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);
    const cascades = resolveCascadeGraph(graph);
    const cases = snapshotCases({
      schema: 1,
      component: "button",
      engine: "chromium",
      theme: { kind: "probe", source: null, css: [] },
      caseCount: 1,
      complete: true,
      exit: 0,
      cases: [{
        id: "filled/m/pressed",
        state: "pressed",
        proof: {
          status: "verified",
          witnesses: [{ kind: "native", node: "0/0", selector: ".mtrl-button" }],
          held: {
            state: "pressed",
            nodes: [
              // Only :hover matched, NOT :active or .active:not(.fade-out).
              { node: "0/0/1", classes: ["mtrl-ripple-wave"], matchedStateSelectors: [":hover"], paintsLayer: true },
            ],
          },
        },
        context: { config: { variant: "filled", size: "m" } },
        nodes: [
          {
            id: "0/0",
            parent: "0",
            parts: ["root"],
            selectors: [".mtrl-button--filled"],
            style: { color: "rgb(68, 85, 102)" },
            paint: { visible: true, opacity: 1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0"),
          },
          {
            id: "0/0/1",
            parent: "0/0",
            parts: ["state-layer"],
            selectors: [".mtrl-ripple-wave"],
            style: { "background-color": "rgb(68, 85, 102)", opacity: "0.1" },
            paint: { visible: true, opacity: 0.1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0/1"),
          },
        ],
      }],
    });

    const [result] = bindProbeTokens({
      roles: [{ id: "md.sys.color.on-primary", kind: "colour", markers: [{ value: "#445566", channel: "rgb" }] }],
      cases,
      sidecar: [{ selector: ".mtrl-button--filled", part: "container", property: "color", role: "md.sys.color.on-primary", channel: "rgb" }],
      targets: [{
        token: "md.comp.button.filled.pressed.state-layer.color",
        component: "button",
        role: "md.sys.color.on-primary",
        part: "state-layer",
        property: "background-color",
        state: "pressed",
        context: { variant: "filled", size: "m" },
      }],
    });
    expect(result?.state).not.toBe("bound");
  });

  test("negative control: unused currentColor fallback does not bind when a defined literal has equal RGB", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [
            { name: "--mtrl-sys-color-on-primary", value: "#445566" },
            { name: "--literal-layer", value: "#445566" },
          ])],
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
          [rule(".mtrl-button--filled", "button", [{ name: "color", value: "var(--mtrl-sys-color-on-primary)" }])],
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
          [rule(".mtrl-ripple-wave", "ripple", [{ name: "background-color", value: "var(--literal-layer, currentColor)" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);
    const cascades = resolveCascadeGraph(graph);
    expect(cascades.get("0/0/1")?.["background-color"]?.currentColor).toBeUndefined();

    const cases = snapshotCases({
      schema: 1,
      component: "button",
      engine: "chromium",
      theme: { kind: "probe", source: null, css: [] },
      caseCount: 1,
      complete: true,
      exit: 0,
      cases: [{
        id: "filled/m/pressed",
        state: "pressed",
        proof: {
          status: "verified",
          witnesses: [
            { kind: "fixture", node: "0/0", selector: ".mtrl-button:active" },
            { kind: "native", node: "0/0", selector: ".mtrl-button" },
          ],
          held: {
            state: "pressed",
            nodes: [
              { node: "0/0/1", classes: ["mtrl-ripple-wave", "active"], matchedStateSelectors: [".active:not(.fade-out)"], paintsLayer: true },
            ],
          },
        },
        context: { config: { variant: "filled", size: "m" } },
        nodes: [
          {
            id: "0/0",
            parent: "0",
            parts: ["root"],
            selectors: [".mtrl-button--filled"],
            style: { color: "rgb(68, 85, 102)" },
            paint: { visible: true, opacity: 1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0"),
          },
          {
            id: "0/0/1",
            parent: "0/0",
            parts: ["state-layer"],
            selectors: [".mtrl-ripple-wave"],
            style: { "background-color": "rgb(68, 85, 102)", opacity: "0.1" },
            paint: { visible: true, opacity: 0.1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0/1"),
          },
        ],
      }],
    });

    const [result] = bindProbeTokens({
      roles: [{ id: "md.sys.color.on-primary", kind: "colour", markers: [{ value: "#445566", channel: "rgb" }] }],
      cases,
      sidecar: [{ selector: ".mtrl-button--filled", part: "container", property: "color", role: "md.sys.color.on-primary", channel: "rgb" }],
      targets: [{
        token: "md.comp.button.filled.pressed.state-layer.color",
        component: "button",
        role: "md.sys.color.on-primary",
        part: "state-layer",
        property: "background-color",
        state: "pressed",
        context: { variant: "filled", size: "m" },
      }],
    });
    expect(result?.state).not.toBe("bound");
  });

  test("negative control: generic active class without pressed receipt does not bind a pressed layer", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-on-primary", value: "#445566" }])],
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
          [rule(".mtrl-button--filled", "button", [{ name: "color", value: "var(--mtrl-sys-color-on-primary)" }])],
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
          [rule(".layer.active", "button", [{ name: "background-color", value: "currentColor" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);
    const cascades = resolveCascadeGraph(graph);
    const cases = snapshotCases({
      schema: 1,
      component: "button",
      engine: "chromium",
      theme: { kind: "probe", source: null, css: [] },
      caseCount: 1,
      complete: true,
      exit: 0,
      cases: [{
        id: "filled/m/pressed",
        state: "pressed",
        proof: {
          status: "verified",
          witnesses: [{ kind: "rest", node: "0/0", selector: ".mtrl-button" }],
          held: {
            state: "pressed",
            nodes: [
              // Generic "active" class with no pressed receipt on the control.
              { node: "0/0/1", classes: ["layer", "active"], matchedStateSelectors: [".active:not(.fade-out)"], paintsLayer: true },
            ],
          },
        },
        context: { config: { variant: "filled", size: "m" } },
        nodes: [
          {
            id: "0/0",
            parent: "0",
            parts: ["root"],
            selectors: [".mtrl-button--filled"],
            style: { color: "rgb(68, 85, 102)" },
            paint: { visible: true, opacity: 1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0"),
          },
          {
            id: "0/0/1",
            parent: "0/0",
            parts: ["state-layer"],
            selectors: [".layer.active"],
            style: { "background-color": "rgb(68, 85, 102)", opacity: "0.1" },
            paint: { visible: true, opacity: 0.1, width: 100, height: 40, background: true },
            ownText: "",
            cascade: cascades.get("0/0/1"),
          },
        ],
      }],
    });

    const [result] = bindProbeTokens({
      roles: [{ id: "md.sys.color.on-primary", kind: "colour", markers: [{ value: "#445566", channel: "rgb" }] }],
      cases,
      sidecar: [{ selector: ".mtrl-button--filled", part: "container", property: "color", role: "md.sys.color.on-primary", channel: "rgb" }],
      targets: [{
        token: "md.comp.button.filled.pressed.state-layer.color",
        component: "button",
        role: "md.sys.color.on-primary",
        part: "state-layer",
        property: "background-color",
        state: "pressed",
        context: { variant: "filled", size: "m" },
      }],
    });
    expect(result?.state).not.toBe("bound");
  });

  test("negative control: zero-weight or mixed color-mix(currentColor) does not witness currentColor", () => {
    const graph = new Map([
      [
        "0",
        collectOwnCascade(
          "0",
          null,
          [rule(":root", "theme", [{ name: "--mtrl-sys-color-on-primary", value: "#445566" }])],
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
          [rule(".mtrl-button--filled", "button", [{ name: "color", value: "var(--mtrl-sys-color-on-primary)" }])],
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
          [rule(".zero-explicit", "button", [{ name: "background-color", value: "color-mix(in srgb, currentColor 0%, #445566)" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0/2",
        collectOwnCascade(
          "0/0/2",
          "0/0",
          [rule(".zero-implicit", "button", [{ name: "background-color", value: "color-mix(in srgb, currentColor, #445566 100%)" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
      [
        "0/0/3",
        collectOwnCascade(
          "0/0/3",
          "0/0",
          [rule(".alpha-mix", "button", [{ name: "background-color", value: "color-mix(in srgb, currentColor 10%, transparent)" }])],
          undefined,
          undefined,
          sheets,
        ),
      ],
    ]);
    const cascades = resolveCascadeGraph(graph);
    expect(cascades.get("0/0/1")?.["background-color"]?.currentColor).toBeUndefined();
    expect(cascades.get("0/0/2")?.["background-color"]?.currentColor).toBeUndefined();
    expect(cascades.get("0/0/3")?.["background-color"]?.currentColor?.sourceNode).toBe("0/0");
  });
});
