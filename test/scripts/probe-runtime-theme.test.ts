import { expect, test } from "bun:test";
import { compileRuntimeProbe } from "../../scripts/conformance/probe-runtime-theme";

test("the fixture stylesheet connects stock Sass helpers to runtime variables", () => {
  const { css, variables, typography, typographyCollisions, stateDeclarations } = compileRuntimeProbe();
  expect(variables["--mtrl-sys-shape-corner-medium"]).toBe("12.01px");
  expect(variables["--mtrl-sys-state-hover-state-layer-opacity"]).toBe("0.081");
  expect(variables["--mtrl-sys-state-focus-state-layer-opacity"]).toBe("0.101");
  expect(variables["--mtrl-sys-state-pressed-state-layer-opacity"]).toBe("0.102");
  expect(variables["--mtrl-sys-state-dragged-state-layer-opacity"]).toBe("0.161");
  expect(typography["label-large"]).toEqual({
    "font-size": "14.01px", "line-height": "20.01px", "letter-spacing": "0.11px", "font-weight": "501",
  });
  expect(typographyCollisions).toEqual([["title-small", "label-large"]]);
  expect(css.includes(".mtrl-button:hover::before{opacity:var(--mtrl-sys-state-hover-state-layer-opacity, 0.08)")).toBe(true);
  expect(css.includes("calc(var(--mtrl-sys-state-pressed-state-layer-opacity, 0.1) * 100%)")).toBe(true);
  expect(css.includes("--mtrl-sys-elevation")).toBe(false);
  expect(stateDeclarations.opacity).toBeGreaterThan(0);
  expect(stateDeclarations.alpha).toBeGreaterThan(0);
});
