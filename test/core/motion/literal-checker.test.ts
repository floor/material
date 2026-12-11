import { expect, test } from "bun:test";
import ts from "typescript";
import { scanSass, scanTypeScript } from "../../../scripts/check-motion-literals";

test.each([
  ["$units: 200; $time: $units * 1ms; a { transition-duration: $time; }", "authored time"],
  ["a { --unused-duration: 200ms; }", "authored time"],
  ["$unused: 200ms;", "authored time"],
  ["@function clock() { @return cubic-bezier(0.2, 0, 0, 1); }", "authored easing"],
  ["$units: 80; $time: $units * 1ms; a { --unused-duration: #{$time}; }", "authored time"],
  ["$source: obscure(); a { transition: opacity $source; }", "unresolved obscure"],
  ["a { transition: opacity var(--unknown); }", "unresolved --unknown"],
])("Sass rejects untracked timings in %s", (source, reason) => {
  expect(scanSass({ "src/styles/fixture.scss": source })[0]?.reason).toContain(reason);
});

test("Sass accepts a component alias whose producer is the token accessor", () => {
  expect(scanSass({
    "src/styles/fixture.scss": `@use "abstract/variables" as tokens;
      $time: tokens.motion("duration-short4");
      a { --custom-thing-duration: #{$time}; transition-duration: $time; }`,
  })).toEqual([]);
});

function checkTypeScript(code: string) {
  const options = { target: ts.ScriptTarget.ESNext, skipLibCheck: true };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (name, version, ...args) => name === "motion-fixture.ts"
    ? ts.createSourceFile(name, code, version, true)
    : original(name, version, ...args);
  return scanTypeScript(ts.createProgram(["motion-fixture.ts"], options, host), new Set(["motion-fixture.ts"]));
}

test.each([
  ["declare function settle(rate: number): void; const rate = 20; const alias = rate; settle(alias);", "authored number 20"],
  ["declare function settle(rate: number): void; declare function opaque(): number; settle(opaque());", "unresolved opaque"],
  [`declare const element: HTMLElement;
    element.style.setProperty("--mtrl-sys-motion-duration-short4", "200ms");
    const timing = getComputedStyle(element).getPropertyValue("--mtrl-sys-motion-duration-short4");
    element.animate([], { duration: timing });
  `, "authored \"200ms\""],
  [`declare const element: HTMLElement;
    const timing = getComputedStyle(element).getPropertyValue("--invented");
    const settings = { duration: timing };
    element.animate([], settings);
  `, "unregistered computed property"],
])("TypeScript rejects timing laundering through %s", (code, reason) => {
  expect(checkTypeScript(code).map(finding => finding.reason).join("\n")).toContain(reason);
});

test("TypeScript accepts generated values through object members and a helper", () => {
  expect(checkTypeScript(`
    import { MOTION_TOKENS } from "./src/core/motion/tokens.generated";
    declare const element: HTMLElement;
    const timings = { enter: MOTION_TOKENS.durations.short4 };
    const settings = (duration: number) => ({ duration });
    element.animate([], settings(timings.enter));
  `)).toEqual([]);
});

test("TypeScript accepts a registered computed token through numeric parsing", () => {
  expect(checkTypeScript(`
    declare const element: HTMLElement;
    const style = window.getComputedStyle(element);
    const duration = Number.parseFloat(style.getPropertyValue("--mtrl-sys-motion-duration-short4").trim());
    element.animate([], { duration });
  `)).toEqual([]);
});

test("TypeScript rejects timing written after option construction", () => {
  expect(checkTypeScript(`
    import { MOTION_TOKENS } from "./src/core/motion/tokens.generated";
    declare const element: HTMLElement;
    const timing = { duration: Number(MOTION_TOKENS.durations.short4) };
    timing.duration = 900;
    element.animate([], timing);
  `)[0]?.reason).toContain("authored number 900");
});
