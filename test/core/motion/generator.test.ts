import { expect, test } from "bun:test";
import { compileString } from "sass";
import { sampleSpring, springProgress } from "../../../scripts/generate-motion-tokens";
import { MOTION_TOKENS } from "../../../src/core/motion/tokens.generated";
import source from "../../../src/core/motion/tokens.json";
import golden from "./spring-480e4fc3.json";

test("expressive samples match the 480e4fc3 stylesheet byte for byte", () => {
  for (const [key, spring] of Object.entries(MOTION_TOKENS.springs.expressive)) {
    expect(spring.easing).toBe(Reflect.get(golden, `spring-${key}-easing`));
    expect(`${spring.durationMs}ms`).toBe(Reflect.get(golden, `spring-${key}-duration`));
  }
  const css = compileString(`
    @use "config" with ($spring-tokens: true);
    @use "motion";
    :root { @include motion.spring-tokens; }
  `, { loadPaths: ["src/styles"] }).css;
  for (const [key, value] of Object.entries(golden)) {
    expect(css).toContain(`--mtrl-sys-motion-${key}: ${value};`);
  }
});

test("clamped fast spatial samples preserve the existing color interpolation", () => {
  const clamped = sampleSpring(source.springs.expressive["fast-spatial"], 3, true);
  expect(clamped).toBe(golden["spring-fast-spatial-clamped-easing"]);
  expect(clamped).not.toBe(golden["spring-fast-spatial-easing"]);
});

test("standard slow spatial keeps the pinned 475 ms duration and snaps its endpoint", () => {
  const slow = source.springs.standard["slow-spatial"];
  expect(slow.durationMs).toBe(475);
  const raw = springProgress(slow.damping, slow.stiffness, slow.durationMs);
  expect(raw.toFixed(6)).toBe("1.001090");
  expect(raw - 1).toBeGreaterThan(0.001);
  const generated = MOTION_TOKENS.springs.standard["slow-spatial"].easing;
  expect(generated.slice(7, -1).split(", ")).toHaveLength(25);
  expect(generated).toStartWith("linear(0, ");
  expect(generated).toEndWith(", 1)");
});
